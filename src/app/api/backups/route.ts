import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authorizeSystemBackup } from '@/lib/system-backup-access';
import { backupHistoryDirectory, createBackupHistory, type BackupEntry } from '@/lib/backup-history';

const installationId=process.env.IASSETSPRO_INSTALLATION_ID;
const history=createBackupHistory(backupHistoryDirectory(installationId,process.cwd()),Boolean(installationId));

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// GET /api/backups — list backup history
export async function GET(req: NextRequest) {
  try {
    const access=await authorizeSystemBackup(req);
    if(!access.ok)return access.response;
    const backups = await history.read();
    return NextResponse.json({ success: true, data: backups },{headers:{'Cache-Control':'private, no-store'}});
  } catch {
    return NextResponse.json({ error: 'Failed to read backup history' }, { status: 500 });
  }
}

// POST /api/backups — create a server-side backup and return downloadable JSON
export async function POST(req: NextRequest) {
  let actor:string|undefined;
  try {
    const access=await authorizeSystemBackup(req);
    if(!access.ok)return access.response;
    const session=access.session;
    actor=session.userId;

    const backupStart = Date.now();

    // ── Export all tables in dependency order ──────────────────────────────
    // One consistent read-only snapshot, never an in-place recovery artifact.
    const {backup,totalRecords}=await db.$transaction(async tx=>{
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout = '15000ms'`;
      const tables: Record<string, any[]> = {};
  
      // 1. CompanyProfile
      const companyProfiles = await tx.companyProfile.findMany();
      tables['companyProfile'] = companyProfiles;
  
      // 2. Plant
      const plants = await tx.plant.findMany();
      tables['plants'] = plants;
  
      // 3. Department
      const departments = await tx.department.findMany();
      tables['departments'] = departments;
  
      // 4. Role, Permission, RolePermission
      const roles = await tx.role.findMany();
      tables['roles'] = roles;
      const permissions = await tx.permission.findMany();
      tables['permissions'] = permissions;
      const rolePermissions = await tx.rolePermission.findMany();
      tables['rolePermissions'] = rolePermissions;
  
      // 5. SystemModule, CompanyModule
      const systemModules = await tx.systemModule.findMany();
      tables['systemModules'] = systemModules;
      const companyModules = await tx.companyModule.findMany();
      tables['companyModules'] = companyModules;
  
      // 6. StatusTransition
      const statusTransitions = await tx.statusTransition.findMany();
      tables['statusTransitions'] = statusTransitions;
  
      // 7. User, UserRole, UserPermission, UserPlant, UserSkill
      const users = await tx.user.findMany({
        select: {
          id: true, username: true, email: true, fullName: true, staffId: true,
          phone: true, avatar: true, department: true, status: true,
          isVendorAdmin: true, notificationPreferences: true, preferences: true,
          primaryTrade: true, createdAt: true, updatedAt: true,
          // Explicitly exclude passwordHash, resetToken, resetTokenExpires
        },
      });
      tables['users'] = users;
  
      const userRoles = await tx.userRole.findMany();
      tables['userRoles'] = userRoles;
      const userPermissions = await tx.userPermission.findMany();
      tables['userPermissions'] = userPermissions;
      const userPlants = await tx.userPlant.findMany();
      tables['userPlants'] = userPlants;
      const userSkills = await tx.userSkill.findMany();
      tables['userSkills'] = userSkills;
  
      // 8. AssetCategory, Asset
      const assetCategories = await tx.assetCategory.findMany();
      tables['assetCategories'] = assetCategories;
      const assets = await tx.asset.findMany();
      tables['assets'] = assets;
  
      // 9. InventoryItem, InventoryLocation, Supplier
      const inventoryItems = await tx.inventoryItem.findMany();
      tables['inventoryItems'] = inventoryItems;
      const inventoryLocations = await tx.inventoryLocation.findMany();
      tables['inventoryLocations'] = inventoryLocations;
      const suppliers = await tx.supplier.findMany();
      tables['suppliers'] = suppliers;
  
      // 10. MaintenanceRequest, MaintenanceRequestComment
      const maintenanceRequests = await tx.maintenanceRequest.findMany();
      tables['maintenanceRequests'] = maintenanceRequests;
      const maintenanceRequestComments = await tx.maintenanceRequestComment.findMany();
      tables['maintenanceRequestComments'] = maintenanceRequestComments;
  
      // 11. WorkOrder and sub-tables
      const workOrders = await tx.workOrder.findMany();
      tables['workOrders'] = workOrders;
      const woTeamMembers = await tx.workOrderTeamMember.findMany();
      tables['workOrderTeamMembers'] = woTeamMembers;
      const woTimeLogs = await tx.workOrderTimeLog.findMany();
      tables['workOrderTimeLogs'] = woTimeLogs;
      const woMaterials = await tx.workOrderMaterial.findMany();
      tables['workOrderMaterials'] = woMaterials;
      const woComments = await tx.workOrderComment.findMany();
      tables['workOrderComments'] = woComments;
      const woStatusHistory = await tx.workOrderStatusHistory.findMany();
      tables['workOrderStatusHistory'] = woStatusHistory;
  
      // 12. PmTemplate, PmTemplateTask, PmSchedule
      const pmTemplates = await tx.pmTemplate.findMany();
      tables['pmTemplates'] = pmTemplates;
      const pmTemplateTasks = await tx.pmTemplateTask.findMany();
      tables['pmTemplateTasks'] = pmTemplateTasks;
      const pmSchedules = await tx.pmSchedule.findMany();
      tables['pmSchedules'] = pmSchedules;
  
      // 13. WorkPackage
      const workPackages = await tx.workPackage.findMany();
      tables['workPackages'] = workPackages;
  
      // 14. Notification
      const notifications = await tx.notification.findMany();
      tables['notifications'] = notifications;
  
      // 15. AuditLog (last 1000 by date desc)
      const auditLogs = await tx.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 1000,
        select:{id:true,userId:true,action:true,entityType:true,entityId:true,plantId:true,departmentId:true,createdAt:true},
      });
      tables['auditLogs'] = auditLogs;
  
      // ── Build backup object ───────────────────────────────────────────────
      const totalRecords = Object.values(tables).reduce((sum, rows) => sum + rows.length, 0);
  
      const backup = {
        format: 'iassetspro-backup',
        version: '3.1.0',
        coverage: 'partial_logical_export',
        restoreSupported:false,
        exportedAt: new Date().toISOString(),
        systemInfo: {
          companyName: companyProfiles[0]?.companyName || 'N/A',
          plantCount: plants.length,
          userCount: users.length,
          assetCount: assets.length,
          workOrderCount: workOrders.length,
        },
        tables,
      };
  
  
      return {backup,totalRecords};
    },{isolationLevel:'RepeatableRead',timeout:60000});
    const jsonStr = JSON.stringify(backup, null, 2);
    const jsonBytes = Buffer.byteLength(jsonStr, 'utf-8');
    const sizeStr = formatBytes(jsonBytes);
    const exportDuration = Date.now() - backupStart;

    // ── Record in history ─────────────────────────────────────────────────
    const entry: BackupEntry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      date: new Date().toISOString(),
      type: 'Manual',
      size: sizeStr,
      status: 'completed',
      recordCount: totalRecords,
      createdBy: session.userId || undefined,
      version: '3.1.0',
    };
    await history.append(entry);

    // ── Return downloadable file ──────────────────────────────────────────
    const filename = `iassetspro-backup-${new Date().toISOString().slice(0, 10)}.json`;

    return new NextResponse(jsonStr, {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control':'private, no-store',
        'X-Backup-Coverage':'partial-logical-export',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'X-Total-Records': totalRecords.toString(),
        'X-Export-Duration-Ms': exportDuration.toString(),
      },
    });
  } catch {
    // Record failed backup attempt
    try {
      if(!actor)throw new Error('No authorized export actor');
      await history.append({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        date: new Date().toISOString(),
        type: 'Manual',
        size: '0 KB',
        status: 'failed',
        createdBy: actor,
        version: '3.1.0',
      });

    } catch { /* ignore history write failure */ }

    return NextResponse.json(
      { success: false, error: 'Backup export failed' },
      { status: 500 }
    );
  }
}
