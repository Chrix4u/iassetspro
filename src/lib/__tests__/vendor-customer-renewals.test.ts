import { describe, expect,it,vi } from 'vitest';
import type {PrismaClient} from '@prisma/client';
import { inspectCustomerRenewals,inspectRenewalNotificationCount } from '../vendor-customer-renewals';
import type {VendorCustomer} from '../vendor-customer-registry';
const c:VendorCustomer={id:'customer',companyId:'company',database:'customer_db',hostname:'customer.example.test',environment:'staging',profile:'full'};
const ep={customerId:c.id,host:'127.0.0.1',port:5432,database:c.database,user:'reader'};
const role={database:c.database,username:ep.user,privileged:false,canWrite:false,outsideReadScope:false,completionReadable:true};
const id='d2f99f10-c390-489d-a089-cb3195e5f211';
const item={moduleId:'repairs-id',code:'repairs',validFrom:'2026-01-01T00:00:00.000Z',validUntil:'2027-01-07T00:00:00.000Z'};
const row={id,companyId:c.companyId,months:12,moduleIds:[item.moduleId],items:[item],status:'pending',createdAt:new Date('2027-01-01Z')};
function fixture(rows:unknown[],ready=true,identity=c.companyId){
 const tx={$executeRaw:vi.fn(),$queryRaw:vi.fn().mockResolvedValueOnce([role]).mockResolvedValueOnce([{name:c.database}]).mockResolvedValueOnce([{id:identity,companyName:'Fixture'}]).mockResolvedValueOnce([{available:ready}]).mockResolvedValueOnce(rows)};
 const db={$transaction:vi.fn(async(cb:(t:typeof tx)=>Promise<unknown>)=>cb(tx))} as unknown as PrismaClient;
 return {tx,db};
}
describe('vendor read-only renewal inbox',()=>{
 it('returns scoped validated customer intent without private actor details or mutation',async()=>{
  const {db,tx}=fixture([row]);expect(await inspectCustomerRenewals(db,c,ep)).toEqual([{id,months:12,items:[item],status:'pending',createdAt:row.createdAt.toISOString()}]);
  expect(tx.$executeRaw.mock.calls[0][0][0]).toBe('SET TRANSACTION READ ONLY');
  const call=tx.$queryRaw.mock.calls[4];expect(call[0].join('')).toContain('vendor_inspection_module_renewals');expect(call[1]).toBe(c.companyId);
 });
 it('reports not commissioned for older schemas and checks company identity before reading',async()=>{
  let f=fixture([],false);expect(await inspectCustomerRenewals(f.db,c,ep)).toBeNull();expect(f.tx.$queryRaw).toHaveBeenCalledTimes(4);
  f=fixture([] as unknown[],true,'wrong');await expect(inspectCustomerRenewals(f.db,c,ep)).rejects.toThrow(/identity/);expect(f.tx.$queryRaw).toHaveBeenCalledTimes(3);
 });
 it('rejects malformed or mismatched records and never implies payment confirmation',async()=>{
  for(const bad of [{...row,companyId:'other'},{...row,items:[{...item,paid:true}]},{...row,status:'paid'},{...row,moduleIds:['other']}])await expect(inspectCustomerRenewals(fixture([bad]).db,c,ep)).rejects.toThrow();
 });
});

it('recognizes a checkout reservation as unresolved intent, not a paid or manually actionable request',async()=>{
 const {db}=fixture([{...row,status:'checkout_pending'}]);
 expect(await inspectCustomerRenewals(db,c,ep)).toEqual([{id,months:12,items:[item],status:'checkout_pending',createdAt:row.createdAt.toISOString()}]);
});

it('counts all pending requests using the scoped inspection view without reading base tables',async()=>{
 let f=fixture([{pending:137}]);expect(await inspectRenewalNotificationCount(f.db,c,ep)).toBe(137);
 expect(f.tx.$executeRaw.mock.calls[0][0][0]).toBe('SET TRANSACTION READ ONLY');
 const call=f.tx.$queryRaw.mock.calls[4];expect(call[0].join('')).toContain('count(*)::int');expect(call[0].join('')).toContain('vendor_inspection_module_renewals');expect(call[1]).toBe(c.companyId);
 f=fixture([],false);expect(await inspectRenewalNotificationCount(f.db,c,ep)).toBeNull();
 f=fixture([],true,'wrong');await expect(inspectRenewalNotificationCount(f.db,c,ep)).rejects.toThrow(/identity/);
});
