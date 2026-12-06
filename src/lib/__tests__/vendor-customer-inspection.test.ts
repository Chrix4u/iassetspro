import { describe,expect,it,vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { inspectVendorCustomer } from '../vendor-customer-inspection';
import type { VendorCustomer } from '../vendor-customer-registry';
const customer:VendorCustomer={id:'pilot',companyId:'company-1',database:'pilot_db',hostname:'pilot.example.test',environment:'staging',profile:'full'};
function fixture(name='pilot_db',companies=[{id:'company-1',companyName:'Fixture'}]){const tx={$executeRaw:vi.fn(),$queryRaw:vi.fn().mockResolvedValue([{name}]),companyProfile:{findMany:vi.fn().mockResolvedValue(companies)},systemModule:{findMany:vi.fn().mockResolvedValue([])}};return {tx,db:{$transaction:vi.fn(async(cb:(t:typeof tx)=>Promise<unknown>)=>cb(tx))} as unknown as PrismaClient};}
describe('vendor customer inspection',()=>{
 it('uses read-only transaction and projects only required data',async()=>{const {db,tx}=fixture();expect(await inspectVendorCustomer(db,customer)).toMatchObject({customer,companyName:'Fixture',modules:[]});expect(tx.$executeRaw.mock.calls[0][0][0]).toBe('SET TRANSACTION READ ONLY');expect(tx.systemModule.findMany.mock.calls[0][0].select).not.toHaveProperty('licenseKey');});
 it('rejects mismatched database, company and multiple company profiles before catalog query',async()=>{for(const {db,tx} of [fixture('wrong_db'),fixture('pilot_db',[{id:'wrong',companyName:'Wrong'}]),fixture('pilot_db',[{id:'company-1',companyName:'Fixture'},{id:'other',companyName:'Other'}])]){await expect(inspectVendorCustomer(db,customer)).rejects.toThrow(/identity/);expect(tx.systemModule.findMany).not.toHaveBeenCalled();}});
});
