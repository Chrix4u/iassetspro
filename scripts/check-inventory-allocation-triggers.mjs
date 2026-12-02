import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
const url=new URL(process.env.DATABASE_URL||'');
if(process.env.CI!=='true'||url.hostname!=='127.0.0.1'||url.pathname!=='/inventory_migration_ci'||url.username!=='inventory_migration_ci')throw Error('Dedicated isolated inventory CI database required');
const db=new pg.Client({connectionString:url.href});
await db.connect();
const id=randomUUID();
const item='item-'+id,source='source-'+id,target='target-'+id,transfer='transfer-'+id;
try{
 await db.query('BEGIN');
 const {rows:[plant]}=await db.query('SELECT id FROM plants ORDER BY id LIMIT 1');
 const {rows:[user]}=await db.query('SELECT id FROM users ORDER BY id LIMIT 1');
 assert.ok(plant&&user,'Seeded isolated plant and actor required');
 for(const loc of [source,target])await db.query('INSERT INTO inventory_locations (id,code,name,"plantId","createdById","updatedAt") VALUES ($1,$1,$1,$2,$3,CURRENT_TIMESTAMP)',[loc,plant.id,user.id]);
 await db.query('INSERT INTO inventory_items (id,"itemCode",name,"plantId","locationId","currentStock",specification,"imageUrls","createdById","updatedAt") VALUES ($1,$1,$1,$2,$3,10,\'\',\'[]\',$4,CURRENT_TIMESTAMP)',[item,plant.id,source,user.id]);
 const balances=async()=>Object.fromEntries((await db.query('SELECT "locationId","availableQty" FROM inventory_stock_allocations WHERE "itemId"=$1',[item])).rows.map(r=>[r.locationId,r.availableQty]));
 const aggregate=async()=>(await db.query('SELECT "currentStock" FROM inventory_items WHERE id=$1',[item])).rows[0].currentStock;
 assert.deepEqual(await balances(),{[source]:10});
 await db.query('INSERT INTO inventory_transfers (id,"transferNumber","itemId","fromLocationId","toLocationId",quantity,"allocationMode","requestedById","updatedAt") VALUES ($1,$1,$2,$3,$4,6,\'allocated\',$5,CURRENT_TIMESTAMP)',[transfer,item,source,target,user.id]);
 await db.query("UPDATE inventory_transfers SET status='in_transit' WHERE id=$1",[transfer]);
 await db.query("UPDATE inventory_transfers SET status='completed' WHERE id=$1",[transfer]);
 assert.deepEqual(await balances(),{[source]:4,[target]:6});assert.equal(await aggregate(),10);
 await db.query('INSERT INTO stock_movements (id,"itemId",type,quantity,"previousStock","newStock","performedById","allocationPlantId","allocationLocationId","allocationUnit","allocationBefore","allocationAfter") VALUES ($1,$2,\'out\',2,10,8,$3,$4,$5,\'each\',6,4)',['move-'+id,item,user.id,plant.id,target]);
 assert.deepEqual(await balances(),{[source]:4,[target]:4});assert.equal(await aggregate(),8);
 const {rows:[journal]}=await db.query("SELECT count(*)::int AS n FROM inventory_balance_events WHERE \"itemId\"=$1 AND \"eventType\" IN ('allocation_transfer_out','allocation_transfer_in','location_out')",[item]);
 assert.equal(journal.n,3);
 console.log('Inventory migration trigger smoke: partial transfer, secondary issue, conservation and journal passed');
}finally{await db.query('ROLLBACK');await db.end();}
