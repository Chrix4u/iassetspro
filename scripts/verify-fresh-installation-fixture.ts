import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { createAdapter } from '../src/lib/create-postgres-adapter';
import { buildOperationalModuleSet } from '../src/lib/module-access';
const url=process.env.DATABASE_URL;
if(process.env.CI!=='true'||!url)throw new Error('CI fixture required');
const target=new URL(url);
if(target.hostname!=='127.0.0.1'||target.pathname!=='/repairs_fresh_install_uat')throw new Error('Isolated fresh installation required');
const db=new PrismaClient({adapter:createAdapter(url)});
async function main(){
 const rows=await db.systemModule.findMany({include:{companyModules:true}});
 assert.ok(rows.length>20);
 assert.deepEqual([...buildOperationalModuleSet(rows)].sort(),['core','modules']);
 assert.ok(rows.filter(m=>!['core','modules'].includes(m.code)).every(m=>!m.isSystemLicensed&&m.companyModules.length===0));
 assert.equal(await db.user.count(),0);assert.equal(await db.workOrder.count(),0);
 assert.ok(await db.role.findUnique({where:{slug:'admin'}}));
 console.log('Fresh installation starts with core only, seeded roles and no operational data.');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>db.$disconnect());
