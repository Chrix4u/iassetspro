import assert from 'node:assert/strict';
import {bootstrapCustomerDatabase,parseBootstrapTarget} from '../src/lib/customer-database-bootstrap';
async function main(){
 const url=process.env.DATABASE_URL;
 if(process.env.CI!=='true'||!url||!process.env.GITHUB_SHA)throw new Error('Hosted CI fixture required');
 const target=parseBootstrapTarget({database:'repairs_fresh_install_uat',owner:'repairs_fresh_owner',host:'127.0.0.1',port:5432,release:process.env.GITHUB_SHA});
 const preview=await bootstrapCustomerDatabase(target,url,'--preview',undefined,true);
 await assert.rejects(bootstrapCustomerDatabase(target,url,'--apply','0'.repeat(64),true),/reviewed bootstrap digest/);
 const result=await bootstrapCustomerDatabase(target,url,'--apply',preview.digest,true);
 assert.ok('initialized' in result&&result.initialized);
 await assert.rejects(bootstrapCustomerDatabase(target,url,'--preview',undefined,true),/not empty/);
 console.log('Dedicated non-privileged database bootstrap accepted once; stale digest and repeat initialization denied.');
}
main().catch(()=>{console.error('Isolated database bootstrap acceptance failed');process.exitCode=1;});
