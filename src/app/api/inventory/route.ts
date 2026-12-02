import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, hasAnyPermission, isAdmin } from '@/lib/auth';
import { getPlantScope, canAccessPlant, getPlantFilterWhere } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { registeredInventoryLocation } from '@/lib/inventory-location-ownership';
import { relocationError } from '@/lib/inventory-relocation';

export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('mode');
    const isLookup = mode === 'lookup';

    // Full inventory browsing is an inventory-workspace privilege. Maintenance
    // execution users get only the constrained lookup shape needed to request
    // materials; inventory.view alone must not expose the inventory workspace.
    const canUseInventoryWorkspace = isAdmin(session) || hasAnyPermission(session, [
      'inventory.view_all',
      'inventory.manage',
      'inventory.create',
      'inventory.update',
      'inventory.stock_in',
      'inventory.stock_out',
      'inventory.reserve',
      'inventory.export',
    ]);
    const canLookupForWork = isAdmin(session) || hasAnyPermission(session, [
      'repair_material_requests.create',
      'repair_material_requests.update',
      'material_requisitions.create',
      'material_requisitions.update',
      // Resource selectors in repair planning / WO editing may look up parts
      // without granting the full Inventory workspace or commercial data.
      'work_orders.create',
      'work_orders.update',
      'maintenance_requests.update',
    ]);

    if (isLookup ? !canLookupForWork && !canUseInventoryWorkspace : !canUseInventoryWorkspace) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const category = searchParams.get('category');
    const lowStock = searchParams.get('lowStock');
    const search = searchParams.get('search');
    const searchPlantId = searchParams.get('plantId');

    // Resolve plant scope (validates X-Plant-ID against user's plant access)
    const plantScope = await getPlantScope(request, session);
    if (plantScope.denyAccess) {
      return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    }

    const where: Record<string, unknown> = { isActive: true };

    if (category) where.category = category;
    if (lowStock === 'true') {
      // Items where currentStock <= minStockLevel
      // In-memory filter handles the comparison (Prisma can't compare two columns)
    }
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { itemCode: { contains: search } },
        { description: { contains: search } },
        { supplier: { contains: search } },
      ];
    }

    // Apply plant scoping fail-closed.
    // - An explicit, validated X-Plant-ID remains authoritative.
    // - A plantId query is allowed only when the actor can access that plant.
    // - Without either, regular users are restricted to their assigned plants.
    // - System-wide users remain unrestricted unless they explicitly request a plant.
    if (plantScope.isScoped && plantScope.plantId) {
      where.plantId = plantScope.plantId;
    } else if (searchPlantId) {
      if (!canAccessPlant(plantScope, searchPlantId)) {
        return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
      }
      where.plantId = searchPlantId;
    } else {
      Object.assign(where, getPlantFilterWhere(plantScope));
    }

    const items = isLookup
      ? await db.inventoryItem.findMany({
          where,
          select: { id: true, itemCode: true, name: true, currentStock: true, minStockLevel: true, unitOfMeasure: true, plantId: true },
          orderBy: { name: 'asc' },
        })
      : await db.inventoryItem.findMany({
          where,
          include: { plant: { select: { id: true, name: true, code: true } }, stockAllocations:{select:{locationId:true,availableQty:true,plantId:true,isActive:true}} },
          orderBy: { name: 'asc' },
        });

    // Post-filter for lowStock (compare currentStock <= minStockLevel)
    let filteredItems = items;
    if (lowStock === 'true') {
      filteredItems = items.filter(item => item.currentStock <= item.minStockLevel);
    }

    return NextResponse.json({ success: true, data: filteredItems });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load inventory items';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (!hasPermission(session, 'inventory.create') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const body = await request.json();
    const {
      itemCode,
      name,
      description,
      category,
      unitOfMeasure,
      currentStock,
      minStockLevel,
      maxStockLevel,
      reorderQuantity,
      unitCost,
      supplier,
      supplierPartNumber,
      location,
      locationId,
      binLocation,
      shelfLocation,
      plantId,
      specification,
      imageUrls,
    } = body;

    if (!name || !itemCode) {
      return NextResponse.json(
        { success: false, error: 'Name and item code are required' },
        { status: 400 }
      );
    }

    if (typeof plantId !== 'string' || !plantId) {
      return NextResponse.json(
        { success: false, error: 'Plant is required' },
        { status: 400 }
      );
    }

    const plantScope = await getPlantScope(request, session);
    if (!(await canWriteInventoryPlant(plantScope, session, plantId))) {
      return NextResponse.json({ success: false, error: 'Plant write access required' }, { status: 403 });
    }

    // Check item code uniqueness
    const existing = await db.inventoryItem.findUnique({ where: { itemCode } });
    if (existing) {
      return NextResponse.json(
        { success: false, error: 'Item code already exists' },
        { status: 400 }
      );
    }

    // Validate plant exists
    const plantExists = await db.plant.findUnique({ where: { id: plantId } });
    if (!plantExists) {
      return NextResponse.json({ success: false, error: 'Plant not found' }, { status: 400 });
    }

    if (currentStock != null && (typeof currentStock !== 'number' || !Number.isFinite(currentStock) || currentStock < 0)) return NextResponse.json({success:false,error:'Opening available stock must be a finite non-negative number'},{status:400});
    if (locationId !== undefined && locationId !== null && typeof locationId !== 'string') return NextResponse.json({success:false,error:'Invalid registered location'},{status:400});
    const item = await db.$transaction(async tx => {
      const registered = locationId ? await registeredInventoryLocation(tx,locationId,plantId) : null;
      const created = await tx.inventoryItem.create({
      data: {
        itemCode,
        name,
        description: description || null,
        category: category || 'other',
        unitOfMeasure: unitOfMeasure || 'each',
        currentStock: currentStock || 0,
        minStockLevel: minStockLevel || 0,
        maxStockLevel: maxStockLevel || null,
        reorderQuantity: reorderQuantity || null,
        unitCost: unitCost || null,
        supplier: supplier || null,
        supplierPartNumber: supplierPartNumber || null,
        locationId: registered?.id || null,
        location: registered?.name || location || null,
        binLocation: binLocation || null,
        shelfLocation: shelfLocation || null,
        plantId,
        specification: specification || '',
        imageUrls: imageUrls || '[]',
        createdById: session.userId,
      },
      include: {
        plant: { select: { id: true, name: true, code: true } },
      },
    });

    // Create audit log
      await tx.auditLog.create({data:{userId:session.userId,plantId,action:'create',entityType:'inventory_item',entityId:created.id,newValues:JSON.stringify({itemCode,name,category,plantId,locationId:registered?.id||null})}});
      return created;
    },{isolationLevel:'Serializable'});

    return NextResponse.json({ success: true, data: item }, { status: 201 });
  } catch (error: unknown) {
    const result=relocationError(error);
    return NextResponse.json({success:false,error:result.status===500?'Failed to create inventory item':result.message},{status:result.status});
  }
}
