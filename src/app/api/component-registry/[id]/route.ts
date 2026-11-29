import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import {
  canDeleteComponentHierarchy,
  canUpdateComponentHierarchy,
  canViewComponentHierarchy,
} from '@/lib/component-registry-permissions';
import { createAuditLog } from '@/lib/audit';
import { canAccessPlant, canAccessPlantStrict, getPlantScope } from '@/lib/plant-scope';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    if (!canViewComponentHierarchy(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;
    const plantScope = await getPlantScope(request, session);
    if (plantScope.denyAccess) {
      return NextResponse.json({ success: false, error: 'Plant access denied' }, { status: 403 });
    }

    const component = await db.componentRegistry.findUnique({
      where: { id },
      include: {
        parent: { select: { id: true, name: true, componentCode: true } },
        children: {
          include: {
            _count: {
              select: { children: true, failureRecords: true, sparePartLinks: true, toolRequirements: true },
            },
          },
          orderBy: { name: 'asc' },
        },
        twin: { select: { id: true, name: true, type: true, assetId: true } },
        asset: { select: { id: true, name: true, assetTag: true, status: true, criticality: true, plantId: true } },
        failureRecords: {
          orderBy: { detectedAt: 'desc' },
          take: 20,
        },
        sparePartLinks: {
          include: {
            inventoryItem: {
              select: { id: true, itemCode: true, name: true, currentStock: true, minStockLevel: true, unitOfMeasure: true, unitCost: true },
            },
          },
        },
        toolRequirements: {
          include: {
            tool: {
              select: { id: true, name: true, toolCode: true, status: true, condition: true },
            },
          },
        },
        pmSchedules: {
          where: { isActive: true },
          select: {
            id: true,
            title: true,
            frequencyType: true,
            frequencyValue: true,
            nextDueDate: true,
            priority: true,
            autoGenerateWO: true,
          },
          orderBy: [{ nextDueDate: 'asc' }, { title: 'asc' }],
        },
        maintenanceHistory: {
          take: 6,
          orderBy: [{ completedAt: 'desc' }, { startedAt: 'desc' }],
          select: {
            id: true,
            maintenanceType: true,
            description: true,
            startedAt: true,
            completedAt: true,
            durationMinutes: true,
            cost: true,
            workOrder: {
              select: { id: true, woNumber: true, title: true, status: true, type: true },
            },
            performedBy: {
              select: { id: true, fullName: true, username: true },
            },
          },
        },
        workOrderComponents: {
          take: 6,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            notes: true,
            createdAt: true,
            workOrder: {
              select: { id: true, woNumber: true, title: true, status: true, type: true, priority: true, plannedEnd: true, actualEnd: true },
            },
          },
        },
        predictiveModels: {
          select: { id: true, modelName: true, modelType: true, trainingStatus: true, accuracy: true },
          orderBy: { createdAt: 'desc' },
        },
        predictionAlerts: {
          where: { isAcknowledged: false },
          select: { id: true, severity: true, message: true },
          take: 10,
        },
        _count: {
          select: {
            children: true,
            failureRecords: true,
            sparePartLinks: true,
            toolRequirements: true,
            pmSchedules: true,
          },
        },
      },
    });

    if (!component) {
      return NextResponse.json({ success: false, error: 'Component not found' }, { status: 404 });
    }
    if (!canAccessPlant(plantScope, component.asset?.plantId)) {
      return NextResponse.json({ success: false, error: 'Plant access denied' }, { status: 403 });
    }

    return NextResponse.json({ success: true, data: component });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load component';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    if (!canUpdateComponentHierarchy(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;
    const body = await request.json();
    const plantScope = await getPlantScope(request, session);
    if (plantScope.denyAccess) {
      return NextResponse.json({ success: false, error: 'Plant access denied' }, { status: 403 });
    }

    const existing = await db.componentRegistry.findUnique({
      where: { id },
      include: { asset: { select: { plantId: true } } },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Component not found' }, { status: 404 });
    }
    if (!canAccessPlant(plantScope, existing.asset?.plantId)) {
      return NextResponse.json({ success: false, error: 'Plant access denied' }, { status: 403 });
    }

    const updateData: Record<string, unknown> = {};
    const allowedFields = [
      'name', 'description', 'componentType', 'manufacturer', 'modelNumber',
      'serialNumber', 'specification', 'operatingParams', 'criticality',
      'lifecycleStatus', 'installedDate', 'expectedLifeHours', 'operatingHours',
      'lastInspection', 'nextInspectionDue', 'healthScore', 'notes',
      'parentId', 'assetId', 'twinId',
    ];

    for (const field of allowedFields) {
      if (body[field] !== undefined) {
        if (['installedDate', 'lastInspection', 'nextInspectionDue'].includes(field) && body[field] !== null) {
          updateData[field] = new Date(body[field]);
        } else if (['expectedLifeHours', 'operatingHours', 'healthScore'].includes(field)) {
          updateData[field] = parseFloat(String(body[field]));
        } else if (['specification', 'operatingParams'].includes(field)) {
          updateData[field] = typeof body[field] === 'string' ? body[field] : JSON.stringify(body[field]);
        } else {
          updateData[field] = body[field];
        }
      }
    }

    if (updateData.assetId !== undefined && updateData.assetId !== existing.assetId) {
      const targetAssetId = updateData.assetId as string | null;
      if (targetAssetId) {
        const targetAsset = await db.asset.findUnique({
          where: { id: targetAssetId },
          select: { plantId: true },
        });
        if (!targetAsset) {
          return NextResponse.json({ success: false, error: 'Asset not found' }, { status: 404 });
        }
        if (!canAccessPlant(plantScope, targetAsset.plantId)) {
          return NextResponse.json({ success: false, error: 'Plant access denied' }, { status: 403 });
        }
      }
    }

    // Validate the effective asset and parent together, including a retained
    // parent when the asset changes.
    const targetAssetId = updateData.assetId !== undefined
      ? (updateData.assetId as string | null) : existing.assetId;
    const targetParentId = updateData.parentId !== undefined
      ? (updateData.parentId as string | null) : existing.parentId;
    if (targetAssetId !== existing.assetId) {
      const children = await db.componentRegistry.findMany({
        where: { parentId: id }, select: { assetId: true },
      });
      if (children.some(child => child.assetId !== targetAssetId)) {
        return NextResponse.json({ success: false, error: 'Component children belong to a different asset' }, { status: 409 });
      }
    }
    if (targetParentId && (targetAssetId !== existing.assetId || targetParentId !== existing.parentId)) {
      if (targetParentId === existing.id) {
        return NextResponse.json({ success: false, error: 'Component cannot be its own parent' }, { status: 400 });
      }
      const parentId = targetParentId;
      const parent = await db.componentRegistry.findUnique({
        where: { id: parentId },
        include: { asset: { select: { plantId: true } } },
      });
      if (!parent) {
        return NextResponse.json({ success: false, error: 'Parent component not found' }, { status: 404 });
      }

      if (!canAccessPlant(plantScope, parent.asset?.plantId)) {
        return NextResponse.json({ success: false, error: 'Plant access denied' }, { status: 403 });
      }

      if (parent.assetId !== targetAssetId) {
        return NextResponse.json(
          { success: false, error: 'Parent component belongs to a different asset' },
          { status: 400 },
        );
      }

      let cursor: typeof parent | null = parent;
      const seen = new Set<string>();
      while (cursor) {
        if (cursor.id === existing.id || seen.has(cursor.id) || seen.size >= 64) {
          return NextResponse.json(
            { success: false, error: 'Parent selection would create a component hierarchy cycle or exceeds the validated depth' },
            { status: 400 },
          );
        }
        if (cursor.assetId !== targetAssetId || !canAccessPlant(plantScope, cursor.asset?.plantId)) {
          return NextResponse.json({ success: false, error: 'Parent hierarchy is outside the selected asset' }, { status: 400 });
        }
        seen.add(cursor.id);
        if (!cursor.parentId) break;
        cursor = await db.componentRegistry.findUnique({
          where: { id: cursor.parentId },
          include: { asset: { select: { plantId: true } } },
        });
        if (!cursor) {
          return NextResponse.json({ success: false, error: 'Parent hierarchy is incomplete' }, { status: 400 });
        }
      }
    }

    // Validate the effective twin even when only the asset is being changed.
    // An existing inconsistent link must be cleared or corrected explicitly.
    const targetTwinId = updateData.twinId !== undefined
      ? (updateData.twinId as string | null) : existing.twinId;
    if (targetTwinId) {
      const twin = await db.digitalTwin.findUnique({
        where: { id: targetTwinId }, select: { assetId: true, asset: { select: { plantId: true } } },
      });
      if (!twin || !canAccessPlantStrict(plantScope, twin.asset.plantId)) {
        return NextResponse.json({ success: false, error: 'Digital twin not found or access denied' }, { status: 404 });
      }
      if (!targetAssetId || twin.assetId !== targetAssetId) {
        return NextResponse.json({ success: false, error: 'Digital twin must belong to the selected machine' }, { status: 400 });
      }
    }

    // Validate serialNumber uniqueness if changing
    if (updateData.serialNumber && updateData.serialNumber !== existing.serialNumber) {
      const existingSerial = await db.componentRegistry.findUnique({ where: { serialNumber: updateData.serialNumber as string } });
      if (existingSerial) {
        return NextResponse.json({ success: false, error: 'Serial number already exists' }, { status: 409 });
      }
    }

    const updated = await db.componentRegistry.update({
      where: { id },
      data: updateData,
      include: {
        parent: { select: { id: true, name: true, componentCode: true } },
        twin: { select: { id: true, name: true } },
        asset: { select: { id: true, name: true, assetTag: true } },
        _count: {
          select: { children: true, failureRecords: true, sparePartLinks: true, toolRequirements: true },
        },
      },
    });

    await createAuditLog(
      session.userId,
      'component_registry',
      'update',
      id,
      {
        oldValues: { name: existing.name, componentType: existing.componentType, criticality: existing.criticality },
        newValues: updateData,
      },
    );

    return NextResponse.json({ success: true, data: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update component';
    if (/P2002|Unique constraint/i.test(message)) {
      return NextResponse.json({ success: false, error: 'Component code or serial number already exists' }, { status: 409 });
    }
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    if (!canDeleteComponentHierarchy(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;
    const plantScope = await getPlantScope(request, session);
    if (plantScope.denyAccess) {
      return NextResponse.json({ success: false, error: 'Plant access denied' }, { status: 403 });
    }

    const existing = await db.componentRegistry.findUnique({
      where: { id },
      include: {
        asset: { select: { plantId: true } },
        _count: { select: { children: true } },
      },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Component not found' }, { status: 404 });
    }
    if (!canAccessPlant(plantScope, existing.asset?.plantId)) {
      return NextResponse.json({ success: false, error: 'Plant access denied' }, { status: 403 });
    }

    // Collect all descendant IDs for cascade deletion
    const getAllDescendantIds = async (parentId: string): Promise<string[]> => {
      const children = await db.componentRegistry.findMany({
        where: { parentId },
        select: { id: true },
      });
      const ids: string[] = [];
      for (const child of children) {
        ids.push(child.id);
        const childIds = await getAllDescendantIds(child.id);
        ids.push(...childIds);
      }
      return ids;
    };

    const descendantIds = await getAllDescendantIds(id);
    const allIds = [id, ...descendantIds];

    await db.componentRegistry.deleteMany({
      where: { id: { in: allIds } },
    });

    await createAuditLog(
      session.userId,
      'component_registry',
      'delete',
      id,
      {
        oldValues: { componentCode: existing.componentCode, name: existing.name },
        newValues: { deleted: true, cascadeCount: descendantIds.length },
      },
    );

    return NextResponse.json({ success: true, data: { deleted: true, cascadeDeleted: descendantIds.length } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to delete component';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}