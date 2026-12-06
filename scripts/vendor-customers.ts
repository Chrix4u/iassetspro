/** Private operator inventory. No credentials or customer records belong in Git. */
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { createAdapter } from '../src/lib/create-postgres-adapter';
import { parseVendorRegistry } from '../src/lib/vendor-customer-registry';
import { inspectVendorCustomer } from '../src/lib/vendor-customer-inspection';

function privateFile(path: string, max: number) {
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  try { const stat=fstatSync(fd); if(!stat.isFile()||stat.uid!==0||(stat.mode&0o077)!==0||stat.size>max) throw new Error('Private root-owned file required'); return readFileSync(fd,'utf8'); }
  finally { closeSync(fd); }
}
async function main(){
  const [root,operation,id,...extra]=process.argv.slice(2);
  if(process.getuid?.()!==0||!root||!isAbsolute(root)||extra.length||!(operation==='--list'&&!id||operation==='--inspect'&&id)) throw new Error('Root operator usage: vendor-customers.ts PRIVATE_DIRECTORY --list | --inspect CUSTOMER_ID');
  const stat=lstatSync(root);
  if(!stat.isDirectory()||stat.uid!==0||(stat.mode&0o077)!==0||realpathSync(root)!==root) throw new Error('Private canonical root-owned directory required');
  const customers=parseVendorRegistry(JSON.parse(privateFile(join(root,'registry.json'),262144)));
  if(operation==='--list'){ console.log(JSON.stringify({customers},null,2));return; }
  const customer=customers.find(c=>c.id===id);
  if(!customer) throw new Error('Unknown customer ID');
  const url=privateFile(join(root,customer.id+'.dsn'),8192).trim();
  if(!/^postgres(?:ql)?:\/\//.test(url)||decodeURIComponent(new URL(url).pathname.slice(1))!==customer.database) throw new Error('Registry connection target mismatch');
  const db=new PrismaClient({adapter:createAdapter(url)});
  try { console.log(JSON.stringify(await inspectVendorCustomer(db,customer),null,2)); }
  finally { await db.$disconnect(); }
}
main().catch(()=>{console.error('Customer inventory operation refused: invalid private registry, unavailable database or identity mismatch. Inspect the private configuration locally.');process.exitCode=1;});
