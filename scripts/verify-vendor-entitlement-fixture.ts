import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { createAdapter } from '../src/lib/create-postgres-adapter';
import { parseVendorManifest } from '../src/lib/vendor-entitlement-plan';
import { executeVendorOperation } from '../src/lib/vendor-entitlement-service';

const url=process.env.DATABASE_URL;
if(process.env.CI!=='true'||process.env.REPAIRS_STANDALONE_FIXTURE!=='1'||!url) throw new Error('CI standalone fixture required');
const target=new URL(url);
if(!['127.0.0.1','localhost','[::1]'].includes(target.hostname)||target.pathname!=='/repairs_standalone_uat') throw new Error('Refusing non-fixture database');
const db=new PrismaClient({adapter:createAdapter(url)});
async function main(){
 const profiles=await db.companyProfile.findMany({take:2});
 assert.ok(profiles.length<=1);
 const profile=profiles[0]??await db.companyProfile.create({data:{companyName:'Vendor entitlement isolated fixture'}});
 const actor=await db.user.create({data:{username:'vendor-entitlement-ci',email:'vendor-entitlement-ci@example.invalid',fullName:'Vendor CI',passwordHash:'unusable-fixture',isVendorAdmin:true,status:'active'}});
 const now=Date.now();
 const dates={validFrom:new Date(now-60000).toISOString(),validUntil:new Date(now+86400000).toISOString()};
 const make=(change:unknown,overrides:Record<string,unknown>={})=>parseVendorManifest({database:'repairs_standalone_uat',companyId:profile.id,actorId:actor.id,reference:'ci-vendor-contract',changes:[change],...overrides});
 const grant=make({code:'assets',action:'grant',...dates});
 await assert.rejects(executeVendorOperation(db,{...grant,companyId:'wrong-company'},'--preview'),/Company identity/);
 await assert.rejects(executeVendorOperation(db,{...grant,actorId:'wrong-actor'},'--preview'),/administrator/);
 // This is a disposable database after the standalone browser scenario.
 const asset=await db.systemModule.findUniqueOrThrow({where:{code:'assets'},include:{companyModules:true}});
 assert.equal(asset.companyModules.length,1);
 const local=asset.companyModules[0];
 assert.equal(local.companyId,'__default__');
 await db.companyModule.update({where:{id:local.id},data:{isActive:true,isEnabled:true,licensedAt:new Date(now),activatedAt:new Date(now)}});
 const renewal=await executeVendorOperation(db,grant,'--preview');
 await executeVendorOperation(db,grant,'--apply',renewal.digest);
 const renewed=await db.companyModule.findUniqueOrThrow({where:{id:local.id}});
 assert.equal(renewed.isActive,true);assert.equal(renewed.isEnabled,true);
 const rev=make({code:'assets',action:'revoke'});
 const before=await db.systemModule.findUniqueOrThrow({where:{code:'assets'},include:{companyModules:true}});
 const preview=await executeVendorOperation(db,rev,'--preview');
 assert.deepEqual(await db.systemModule.findUniqueOrThrow({where:{code:'assets'},include:{companyModules:true}}),before);
 await assert.rejects(executeVendorOperation(db,rev,'--apply','0'.repeat(64)),/Plan changed/);
 await executeVendorOperation(db,rev,'--apply',preview.digest);
 let state=await db.systemModule.findUniqueOrThrow({where:{code:'assets'},include:{companyModules:true}});
 assert.equal(state.isSystemLicensed,false);assert.ok(state.companyModules.every(c=>!c.isEnabled&&!c.isActive));
 const next=await executeVendorOperation(db,grant,'--preview');
 await executeVendorOperation(db,grant,'--apply',next.digest);
 state=await db.systemModule.findUniqueOrThrow({where:{code:'assets'},include:{companyModules:true}});
 assert.equal(state.isSystemLicensed,true);assert.ok(state.companyModules.every(c=>!c.isEnabled&&!c.isActive));
 assert.equal(await db.auditLog.count({where:{userId:actor.id,entityType:'vendor_entitlement'}}),3);
 console.log('Vendor entitlement fixture: preview, target/actor rejection, stale digest denial, renewal preserving activation, revoke, regrant without activation and three audit records verified.');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
