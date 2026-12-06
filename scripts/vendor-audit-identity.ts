/** Run only from a trusted, root-owned operator workspace. Never run from a web request. */
import { closeSync,constants,fstatSync,openSync,readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { createAdapter } from '../src/lib/create-postgres-adapter';
import { parseVendorIdentityManifest,provisionVendorAuditIdentity } from '../src/lib/vendor-audit-identity';
async function main(){
 const [file,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!file||extra.length||!(mode==='--preview'&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Authorized operator manifest and reviewed operation required');
 const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);let raw:unknown;
 try{const stat=fstatSync(fd);if(!stat.isFile()||stat.uid!==0||(stat.mode&0o077)!==0||stat.size>8192)throw new Error('Private root-owned manifest required');raw=JSON.parse(readFileSync(fd,'utf8'));}finally{closeSync(fd);}
 const manifest=parseVendorIdentityManifest(raw);const url=process.env.DATABASE_URL;
 if(!url||!/^postgres(?:ql)?:\/\//.test(url)||decodeURIComponent(new URL(url).pathname.slice(1))!==manifest.database)throw new Error('Database target mismatch');
 const db=new PrismaClient({adapter:createAdapter(url)});try{console.log(JSON.stringify(await provisionVendorAuditIdentity(db,manifest,mode,digest),null,2));}finally{await db.$disconnect();}
}
main().catch(()=>{console.error('Vendor audit identity provisioning refused; verify private manifest, company and database target.');process.exitCode=1;});
