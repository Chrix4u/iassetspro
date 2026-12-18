import { hasPartTarget } from '@/lib/maintenance-target-policy';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, isAdmin, hasPermission } from '@/lib/auth';
import { getPlantScope, applyPlantScope } from '@/lib/plant-scope';
import { findAssetIdsByLiveLocationSearch, getAssetLiveLocationMap } from '@/lib/functional-location/live-location';
import { buildMaintenanceLocationSnapshot } from '@/lib/functional-location/maintenance-snapshot';
import { notifyUser, notifyAdmins } from '@/lib/notifications';
import {
  getMaintenanceApproverEligibility,
  maintenanceApproverErrorMessage,
} from '@/lib/maintenance-approvers';

const MR_NUMBER_LOCK_KEY = 482030910;

export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (
      !hasPermission(session, 'maintenance_requests.view') &&
      !hasPermission(session, 'maintenance_requests.view_own') &&
      !isAdmin(session)
    ) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const hasViewAll =
      hasPermission(session, 'maintenance_requests.view') ||
      hasPermission(session, 'maintenance_requests.view_all') ||
      isAdmin(session);

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const priority = searchParams.get('priority');
    const category = searchParams.get('category');
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '20', 10);
    const search = searchParams.get('search');
    const machineId = searchParams.get('assetId');
    if(machineId&&machineId.length>128)return NextResponse.json({success:false,error:'Invalid machine filter'},{status:400});

    const plantScope = await getPlantScope(request, session);
    const where: Record<string, unknown> = {};
    if(machineId)where.assetId=machineId;

    if (status) {
      const statuses = status.split(',').map((s) => s.trim()).filter(Boolean);
      where.status = statuses.length > 1 ? { in: statuses } : statuses[0];
    }
    if (priority) where.priority = priority;
    if (category) where.category = category;

    if (!hasViewAll) {
      where.requestedBy = session.userId;
    } else if (!isAdmin(session)) {
      if (session.roles.includes('maintenance_supervisor')) {
        const supervisedDepts = await db.department.findMany({
          where: { supervisorId: session.userId },
          select: { id: true },
        });
        const supervisedDeptIds = supervisedDepts.map((d) => d.id);
        if (supervisedDeptIds.length > 0) {
          where.OR = [
            { supervisorId: session.userId },
            { departmentId: { in: supervisedDeptIds } },
          ];
        } else {
          where.supervisorId = session.userId;
        }
      } else if (session.roles.includes('maintenance_technician')) {
        where.OR = [
          { requestedBy: session.userId },
          { workOrder: { assignedTo: session.userId } },
        ];
      }
    }

    if (plantScope) applyPlantScope(where, plantScope);

    if (search) {
      const locationAssetIds = await findAssetIdsByLiveLocationSearch(search);
      where.AND = [{
        OR: [
          { title: { contains: search } },
          { requestNumber: { contains: search } },
          { assetName: { contains: search } },
          { functionalLocationNameSnapshot: { contains: search, mode: 'insensitive' } },
          { functionalLocationCodeSnapshot: { contains: search, mode: 'insensitive' } },
          { functionalLocationPathSnapshot: { contains: search, mode: 'insensitive' } },
          { functionalLocationPathCodeSnapshot: { contains: search, mode: 'insensitive' } },
          { assetId: { in: locationAssetIds } },
        ],
      }];
    }

    const [requests, total] = await Promise.all([
      db.maintenanceRequest.findMany({
        where: Object.keys(where).length > 0 ? where : undefined,
        include: {
          asset: { select: { id: true, name: true, assetTag: true, serialNumber: true } },
          requester: { select: { id: true, fullName: true, username: true } },
          supervisor: { select: { id: true, fullName: true, username: true } },
          approver: { select: { id: true, fullName: true, username: true } },
          assignedPlanner: { select: { id: true, fullName: true, username: true } },
          workOrder: { select: { id: true, woNumber: true, title: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.maintenanceRequest.count({
        where: Object.keys(where).length > 0 ? where : undefined,
      }),
    ]);

    const assetIds = [...new Set(requests.map((row) => row.asset?.id || row.assetId).filter((id): id is string => Boolean(id)))];
    const liveLocations = await getAssetLiveLocationMap(assetIds);
    const enrichedRequests = requests.map((row) => ({
      ...row,
      asset: row.asset
        ? { ...row.asset, functionalLocation: liveLocations.get(row.asset.id) ?? null }
        : row.asset,
    }));

    return NextResponse.json({
      success: true,
      data: enrichedRequests,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load maintenance requests';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (!hasPermission(session, 'maintenance_requests.create') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const body = await request.json();
    if (hasPartTarget(body) || (Array.isArray(body.componentIds) && body.componentIds.length)) return NextResponse.json({success:false,error:'Repair requests target the asset or machine. Record suspected part details in the description.'},{status:400});
    const {
      title,
      description,
      priority,
      category,
      assetId,
      assetName,
      location,
      departmentId,
      plantId,
      machineDownStatus,
      supervisorId: explicitSupervisorId,
      estimatedHours,
      slaHours,
      plannedStart,
      plannedEnd,
      notes,
    } = body;
    // A down flag alone does not establish the physical breakdown timestamp.
    // The operator can confirm it happened now or supply the observed time.
    const confirmedBreakdown = body.breakdownOccurredNow === true ? new Date()
      : typeof body.breakdownOccurredAt === 'string' && body.breakdownOccurredAt.trim() ? new Date(body.breakdownOccurredAt) : null;
    if (confirmedBreakdown && (machineDownStatus !== true || !assetId || !Number.isFinite(confirmedBreakdown.getTime()) || confirmedBreakdown.getTime() > Date.now())) {
      return NextResponse.json({ success:false, error:'Confirmed breakdown requires a registered down machine and a valid non-future occurrence time' }, {status:400});
    }
    const supervisorWasExplicit = Boolean(explicitSupervisorId);

    if (!title || !String(title).trim()) {
      return NextResponse.json({ success: false, error: 'Title is required' }, { status: 400 });
    }

    const normalizedAssetName = typeof assetName === 'string' ? assetName.trim() : '';
    if (!assetId && !normalizedAssetName) {
      return NextResponse.json(
        { success: false, error: 'Select a registered asset or enter the name of an unregistered machine/asset (not a part)' },
        { status: 400 },
      );
    }

    let resolvedPlantId: string | null = plantId || null;
    const requestedScope=await getPlantScope(request,session);
    if(requestedScope.denyAccess||(requestedScope.isScoped&&resolvedPlantId&&requestedScope.plantId!==resolvedPlantId))return NextResponse.json({success:false,error:'Plant access denied'},{status:403});
    if(assetId&&!resolvedPlantId){const target=await db.asset.findUnique({where:{id:assetId},select:{plantId:true}});if(!target)return NextResponse.json({success:false,error:'Asset not found'},{status:404});resolvedPlantId=target.plantId;}
    if(requestedScope.isScoped&&resolvedPlantId&&requestedScope.plantId!==resolvedPlantId)return NextResponse.json({success:false,error:'Selected asset belongs to a different plant scope'},{status:403});
    if (!resolvedPlantId) {
      const plantScope = await getPlantScope(request, session);
      if (plantScope.denyAccess) {
        return NextResponse.json({ success: false, error: 'Plant access denied' }, { status: 403 });
      }
      if (plantScope.isScoped && plantScope.plantId) {
        resolvedPlantId = plantScope.plantId;
      }
    }
    if (!resolvedPlantId) {
      const primaryPlant = await db.userPlant.findFirst({
        where: { userId: session.userId, isPrimary: true },
        select: { plantId: true },
      });
      resolvedPlantId = primaryPlant?.plantId ?? null;
    }
    if (!resolvedPlantId && !isAdmin(session)) {
      const anyPlant = await db.userPlant.findFirst({
        where: { userId: session.userId },
        select: { plantId: true },
      });
      resolvedPlantId = anyPlant?.plantId ?? null;
    }
    if (!resolvedPlantId) {
      return NextResponse.json(
        { success: false, error: 'Plant selection required. You must specify a plant for maintenance requests.' },
        { status: 400 },
      );
    }

    if (!isAdmin(session)) {
      const plantAccess = await db.userPlant.findUnique({
        where: { userId_plantId: { userId: session.userId, plantId: resolvedPlantId } },
        select: { id: true },
      });
      if (!plantAccess) {
        return NextResponse.json(
          { success: false, error: 'You do not have access to the selected plant' },
          { status: 403 },
        );
      }
    }

    let resolvedAssetName: string | null = normalizedAssetName || null;

    if (assetId) {
      const asset = await db.asset.findUnique({
        where: { id: assetId },
        select: { id: true, plantId: true, name: true },
      });
      if (!asset) {
        return NextResponse.json({ success: false, error: 'Asset not found' }, { status: 404 });
      }
      if (asset.plantId !== resolvedPlantId) {
        return NextResponse.json(
          { success: false, error: 'Asset does not belong to the selected plant' },
          { status: 400 },
        );
      }
      resolvedAssetName = asset.name;
    }

    let resolvedDepartmentId: string | null = departmentId || null;
    let resolvedSupervisorId: string | null = explicitSupervisorId || null;

    if (resolvedDepartmentId) {
      const department = await db.department.findUnique({
        where: { id: resolvedDepartmentId },
        select: { id: true, plantId: true, supervisorId: true },
      });
      if (!department) {
        return NextResponse.json({ success: false, error: 'Department not found' }, { status: 404 });
      }
      if (department.plantId !== resolvedPlantId) {
        return NextResponse.json(
          { success: false, error: 'Department does not belong to the selected plant' },
          { status: 400 },
        );
      }
      if (!resolvedSupervisorId) resolvedSupervisorId = department.supervisorId ?? null;
    } else {
      const requester = await db.user.findUnique({
        where: { id: session.userId },
        select: { department: true },
      });
      const legacyDepartment = requester?.department?.trim();
      if (legacyDepartment) {
        const department = await db.department.findFirst({
          where: {
            plantId: resolvedPlantId,
            OR: [
              { id: legacyDepartment },
              { code: legacyDepartment },
              { name: legacyDepartment },
            ],
          },
          select: { id: true, supervisorId: true },
        });
        if (department) {
          resolvedDepartmentId = department.id;
          if (!resolvedSupervisorId) resolvedSupervisorId = department.supervisorId ?? null;
        }
      }
    }

    if (resolvedSupervisorId) {
      const eligibility = await getMaintenanceApproverEligibility(
        resolvedSupervisorId,
        resolvedPlantId,
      );
      if (!eligibility.eligible) {
        if (supervisorWasExplicit) {
          return NextResponse.json(
            { success: false, error: maintenanceApproverErrorMessage(eligibility.reason) },
            { status: 400 },
          );
        }

        console.warn(
          `[POST /api/maintenance-requests] Ignoring stale department supervisor ${resolvedSupervisorId}: ${eligibility.reason}`,
        );
        resolvedSupervisorId = null;
      }
    }

    const liveLocationMap = assetId ? await getAssetLiveLocationMap([assetId]) : new Map();
    const maintenanceLocationSnapshot = buildMaintenanceLocationSnapshot(
      assetId ? liveLocationMap.get(assetId) ?? null : null,
    );

    const now = new Date();
    const requestPrefix = `MR-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const canonicalPattern = new RegExp(`^${requestPrefix}-(\\d{4})$`);

    const mr = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${MR_NUMBER_LOCK_KEY})`);

      const candidates = await tx.maintenanceRequest.findMany({
        where: { requestNumber: { startsWith: requestPrefix } },
        select: { requestNumber: true },
      });

      let maxSequence = 0;
      for (const candidate of candidates) {
        const match = canonicalPattern.exec(candidate.requestNumber);
        if (!match) continue;
        const sequence = Number.parseInt(match[1], 10);
        if (Number.isFinite(sequence)) maxSequence = Math.max(maxSequence, sequence);
      }

      const requestNumber = `${requestPrefix}-${String(maxSequence + 1).padStart(4, '0')}`;
      const created = await tx.maintenanceRequest.create({
        data: {
          requestNumber,
          title,
          description: description || null,
          priority: priority || 'medium',
          category: category || null,
          assetId: assetId || null,
          assetName: resolvedAssetName,
          ...maintenanceLocationSnapshot,
          location: location || null,
          departmentId: resolvedDepartmentId,
          plantId: resolvedPlantId,
          requestedBy: session.userId,
          supervisorId: resolvedSupervisorId,
          machineDownStatus: machineDownStatus || false,
          estimatedHours: estimatedHours || null,
          slaHours: slaHours || null,
          plannedStart: plannedStart ? new Date(plannedStart) : null,
          plannedEnd: plannedEnd ? new Date(plannedEnd) : null,
          notes: notes || null,
        },
        include: {
          requester: { select: { id: true, fullName: true, username: true } },
          supervisor: { select: { id: true, fullName: true, username: true } },
        },
      });
      if (confirmedBreakdown && created.assetId && created.plantId) {
        // Serialize duplicate open outage admission on the same machine.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'repair-outage:' + created.assetId}, 0))`;
        const existing = await tx.machineOutageEvent.findFirst({
          where:{assetId:created.assetId, restoredAt:null, status:'open', isPlanned:false, operationalRepair:false},
          select:{id:true},
        });
        if (existing) throw new Error('OPEN_MACHINE_OUTAGE_EXISTS');
        await tx.machineOutageEvent.create({data:{
          assetId:created.assetId, plantId:created.plantId, departmentId:created.departmentId,
          maintenanceRequestId:created.id, occurredAt:confirmedBreakdown, reportedAt:created.createdAt,
          title:created.title.slice(0,255), status:'open', provisional:true,
          failureClassified:'qualifying', createdById:session.userId,
        }});
      }
      return created;
    });

    if (resolvedSupervisorId && resolvedSupervisorId !== session.userId) {
      const desc = description ? description.substring(0, 120) : '';
      const assetInfo = resolvedAssetName || '';
      const priorityLabel = (priority || 'medium').toUpperCase();
      await notifyUser(
        resolvedSupervisorId,
        'mr_assigned',
        `New MR: ${mr.requestNumber} [${priorityLabel}]`,
        `"${mr.title}"${assetInfo ? ` — ${assetInfo}` : ''}\nSubmitted by ${mr.requester?.fullName || 'Unknown'}${desc ? `\n${desc}` : ''}`,
        'maintenance_request',
        mr.id,
        `mr-detail?id=${mr.id}`,
        { forceSms: true },
      );
    }

    await notifyAdmins(
      'mr_assigned',
      `New MR: ${mr.requestNumber}`,
      `"${mr.title}" submitted by ${mr.requester?.fullName || 'Unknown'}${description ? `\n${description.substring(0, 100)}` : ''}`,
      'maintenance_request',
      mr.id,
      `mr-detail?id=${mr.id}`,
      { forceSms: true },
    );

    return NextResponse.json({ success: true, data: mr }, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === 'OPEN_MACHINE_OUTAGE_EXISTS') return NextResponse.json({success:false,error:'This machine already has an open outage. Review the existing breakdown before creating another confirmed outage.'},{status:409});
    const message = error instanceof Error ? error.message : 'Failed to create maintenance request';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
