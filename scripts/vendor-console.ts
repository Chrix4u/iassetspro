/** Separate, non-root, loopback-only operator service. Never reverse proxy publicly. */
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { isAbsolute, join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { createRequestLedger } from '../src/lib/vendor-request-ledger';
import { createVendorConsoleHandler } from '../src/lib/vendor-console';
import { parseConsoleOperators } from '../src/lib/vendor-console-operators';
import { parseVendorRegistry } from '../src/lib/vendor-customer-registry';
import { inspectRequestStatuses } from '../src/lib/vendor-request-status';
import { inspectVendorCustomer } from '../src/lib/vendor-customer-inspection';

function main(){
 const [root,rawPort,...extra]=process.argv.slice(2);const uid=process.getuid?.();const port=Number(rawPort??'8789');
 if(uid===undefined||uid===0||!root||!isAbsolute(root)||extra.length||!Number.isInteger(port)||port<1024||port>65535)throw new Error('Dedicated non-root operator account required');
 const checkRoot=()=>{const stat=lstatSync(root);if(!stat.isDirectory()||stat.uid!==uid||(stat.mode&0o077)!==0||realpathSync(root)!==root)throw new Error('Private canonical operator directory required');};
 const file=(name:string,max:number)=>{checkRoot();const fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const stat=fstatSync(fd);if(!stat.isFile()||stat.uid!==uid||(stat.mode&0o077)!==0||stat.size>max)throw new Error('Private operator file required');return readFileSync(fd,'utf8');}finally{closeSync(fd);}};
 const list=()=>parseVendorRegistry(JSON.parse(file('registry.json',262144)));
 const operators=()=>parseConsoleOperators(JSON.parse(file('operators.json',262144)));
 list();operators();const ledger=createRequestLedger(join(root,'requests'),uid);const host='127.0.0.1:'+port;
 const withCustomer=async<T>(customer:ReturnType<typeof list>[number],fn:(db:PrismaClient)=>Promise<T>)=>{
   const url=file(customer.id+'.dsn',8192).trim();if(!/^postgres(?:ql)?:\/\//.test(url)||decodeURIComponent(new URL(url).pathname.slice(1))!==customer.database)throw new Error('Target mismatch');
   const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,connectionTimeoutMillis:5000,max:1})});try{return await fn(db);}finally{await db.$disconnect();}
 };
 const server=createServer({maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000},createVendorConsoleHandler({host,operators,list,ledger,audit:event=>console.log(JSON.stringify({type:'vendor_console_access',at:new Date().toISOString(),...event})),inspect:customer=>withCustomer(customer,db=>inspectVendorCustomer(db,customer)),statuses:(customer,receipts)=>withCustomer(customer,db=>inspectRequestStatuses(db,customer,receipts))}));server.maxConnections=20;server.keepAliveTimeout=2000;server.listen(port,'127.0.0.1',()=>console.log('Private read-only vendor console listening on '+host));
 server.on('error',()=>{console.error('Private vendor console could not bind');process.exitCode=1;});
}
try{main();}catch{console.error('Vendor console refused: verify dedicated operator account, private registry, token and port.');process.exitCode=1;}
