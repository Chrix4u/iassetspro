/** Vendor operator only: preview, then apply an exact reviewed plan to one DB. */
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { createAdapter } from '../src/lib/create-postgres-adapter';
import { parseVendorManifest } from '../src/lib/vendor-entitlement-plan';
import { executeVendorOperation } from '../src/lib/vendor-entitlement-service';

async function main() {
  const [file, mode, digest, ...extra] = process.argv.slice(2);
  if (process.getuid?.() !== 0 || !file || extra.length || !(mode==='--preview' && !digest || mode==='--apply' && /^[a-f0-9]{64}$/.test(digest??''))) throw new Error('Root operator usage: vendor-entitlements.ts MANIFEST --preview | --apply DIGEST');
  const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  let manifest: ReturnType<typeof parseVendorManifest>;
  try {
    const stat=fstatSync(fd);
    if(!stat.isFile() || stat.uid!==0 || (stat.mode & 0o077)!==0 || stat.size>65536) throw new Error('Manifest must be a root-owned private regular file, at most 64 KiB');
    manifest=parseVendorManifest(JSON.parse(readFileSync(fd,'utf8')));
  } finally { closeSync(fd); }
  const url = process.env.DATABASE_URL;
  if (!url || !/^postgres(?:ql)?:\/\//.test(url) || decodeURIComponent(new URL(url).pathname.slice(1))!==manifest.database) throw new Error('Explicit target DATABASE_URL must match manifest database');
  const db = new PrismaClient({adapter:createAdapter(url)});
  try {
    const result=await executeVendorOperation(db,manifest,mode,digest);
    console.log(JSON.stringify(result,null,2));
  }finally{await db.$disconnect();}
}
main().catch(error=>{console.error('Vendor entitlement operation refused:',error instanceof Error && !('code' in error)?error.message:'database or transaction failure');process.exitCode=1;});
