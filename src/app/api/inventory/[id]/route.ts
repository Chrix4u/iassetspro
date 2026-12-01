import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, hasAnyPermission, isAdmin } from '@/lib/auth';
import { canAccessPlantStrict, getPlantScope } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { assertNoOpenReservations } from '@/lib/inventory-reservation-guards';
import { registeredInventoryLocation } from '@/lib/inventory-location-ownership';
import { reject, relocationError } from '@/lib/inventory-relocation';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    if (!isAdmin(session) && !hasAnyPermission(session, ['inventory.view_all', 'inventory.manage', 'inventory.create', 'inventory.update', 'inventory.stock_in', 'inventory.stock_out', 'inventory.reserve', 'inventory.export'])) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }
    const { id } = await params;
    const scope = await getPlantScope(request, session);

    const item = await db.inventoryItem.findUnique({
      where: { id },
      include: {
        plant: { select: { id: true, name: true, code: true } },
        createdBy: { select: { id: true, fullName: true, username: true } },
        stockMovements: {
          include: {
            performedBy: { select: { id: true, fullName: true, username: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!item) {
      return NextResponse.json(
        { success: false, error: 'Inventory item not found' },
        { status: 404 }
      );
    }

    if (!canAccessPlantStrict(scope, item.plantId)) return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    return NextResponse.json({ success: true, data: item });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load inventory item';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (!hasPermission(session, 'inventory.update') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;
    const body = await request.json();

    const existing = await db.inventoryItem.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Inventory item not found' },
        { status: 404 }
      );
    }

    const scope = await getPlantScope(request, session);
    if (!(await canWriteInventoryPlant(scope, session, existing.plantId))) {
      return NextResponse.json({ success: false, error: 'Plant write access required' }, { status: 403 });
    }
    if (body.plantId !== undefined && body.plantId !== existing.plantId) {
      return NextResponse.json({ success: false, error: 'Inventory item plant is immutable; use the inventory transfer workflow for stock movements' }, { status: 400 });
    }
    // Build update data
    const updateData: Record<string, unknown> = {};
    const allowedFields = [
      'name', 'description', 'category', 'unitOfMeasure', 'minStockLevel',
      'maxStockLevel', 'reorderQuantity', 'unitCost', 'supplier',
      'supplierPartNumber', 'location', 'binLocation', 'shelfLocation',
      'specification', 'imageUrls', 'isActive',
    ];

    for (const field of allowedFields) {
      if (body[field] !== undefined) {
        updateData[field] = body[field];
      }
    }

    // Check item code uniqueness if changing
    if (body.itemCode && body.itemCode !== existing.itemCode) {
      const codeExists = await db.inventoryItem.findUnique({ where: { itemCode: body.itemCode } });
      if (codeExists) {
        return NextResponse.json(
          { success: false, error: 'Item code already exists' },
          { status: 400 }
        );
      }
      updateData.itemCode = body.itemCode;
    }

    const updated = await db.$transaction(async tx => {
      // A registered location can only change through an approved relocation.
      // A previously unregistered item may be bound once after physical review.
      const supplied = body.locationId;
      if((supplied!==undefined&&supplied!==existing.locationId)||(body.unitOfMeasure!==undefined&&body.unitOfMeasure!==existing.unitOfMeasure)||body.isActive===false)await assertNoOpenReservations(tx,id);
      if(supplied!==undefined&&supplied!==existing.locationId){
        if(existing.locationId!==null||typeof supplied!=='string'||!supplied||body.confirmLocation!==true)return reject(409,'Registered location changes require the relocation workflow; initial binding requires physical confirmation');
        if(await tx.inventoryTransfer.findFirst({where:{itemId:id},select:{id:true}}))return reject(409,'Existing transfer history requires reconciliation before binding');
        const registered=await registeredInventoryLocation(tx,supplied,existing.plantId);
        updateData.locationId=registered.id;updateData.location=registered.name;
      }else if(existing.locationId!==null){
        // Preserve the established physical association and canonical label.
        delete updateData.location;
      }
      const result = await tx.inventoryItem.update({
      where: { id, plantId: existing.plantId, locationId: existing.locationId, updatedAt:existing.updatedAt },
      data: updateData,
      include: {
        plant: { select: { id: true, name: true, code: true } },
      },
    });

    // Create audit log
      await tx.auditLog.create({data:{userId:session.userId,plantId:existing.plantId,action:'update',entityType:'inventory_item',entityId:id,oldValues:JSON.stringify({name:existing.name,itemCode:existing.itemCode,locationId:existing.locationId}),newValues:JSON.stringify(updateData)}});
      return result;
    },{isolationLevel:'Serializable'});

    return NextResponse.json({ success: true, data: updated });
  } catch (error: unknown) {
    const result=relocationError(error);
    return NextResponse.json({success:false,error:result.status===500?'Failed to update inventory item':result.message},{status:result.status});
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    if (!hasPermission(session, 'inventory.delete') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;

    const existing = await db.inventoryItem.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Inventory item not found' },
        { status: 404 }
      );
    }

    const scope = await getPlantScope(request, session);
    if (!(await canWriteInventoryPlant(scope, session, existing.plantId))) {
      return NextResponse.json({ success: false, error: 'Plant write access required' }, { status: 403 });
    }
    // Soft delete (isActive=false)
    const deactivated=await db.$transaction(async tx=>{
      await assertNoOpenReservations(tx,id);
      const row=await tx.inventoryItem.update({where:{id,plantId:existing.plantId,updatedAt:existing.updatedAt},data:{isActive:false}});
      await tx.auditLog.create({data:{userId:session.userId,plantId:existing.plantId,action:'delete',entityType:'inventory_item',entityId:id,oldValues:JSON.stringify({name:existing.name,itemCode:existing.itemCode,isActive:existing.isActive}),newValues:JSON.stringify({isActive:false})}});
      return row;
    },{isolationLevel:'Serializable'});

    return NextResponse.json({ success: true, data: deactivated });
  } catch (error: unknown) {
    const {status,message}=relocationError(error);
    return NextResponse.json({success:false,error:status===500?'Failed to deactivate inventory item':message},{status});
  }
}
