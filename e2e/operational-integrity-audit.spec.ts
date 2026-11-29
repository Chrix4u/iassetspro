import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { PrismaClient } from '@prisma/client';
import { createAdapter } from '../src/lib/create-postgres-adapter';

test('isolated historical integrity audit returns aggregate counts only',async()=>{
  if(process.env.CI!=='true'||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000'||
    !process.env.DATABASE_URL?.includes('/platform_e2e?schema=public')){
    throw new Error('Historical audit verification requires disposable platform CI');
  }
  const sql=await readFile('scripts/audit-operational-integrity.sql','utf8');
  const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
  try{
    const rows=await db.$transaction(async tx=>{
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return tx.$queryRawUnsafe<Array<{check_name:string;flagged:bigint}>>(sql);
    });
    expect(rows).toHaveLength(13);
    expect(new Set(rows.map(r=>r.check_name)).size).toBe(13);
    expect(rows.every(r=>typeof r.flagged==='bigint'&&Number(r.flagged)>=0)).toBe(true);
    expect(rows.every(r=>Object.keys(r).sort().join(',')==='check_name,flagged')).toBe(true);
  }finally{await db.$disconnect();}
});
