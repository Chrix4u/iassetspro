import {Prisma} from '@prisma/client';
// Normalize JSON from actual parsed or constructed data, rejecting unsupported
// primitives and non-finite numbers rather than hiding them in storage.
export function documentJson(value:unknown):Prisma.InputJsonValue|typeof Prisma.DbNull|undefined {
  if(value===undefined)return undefined;
  if(value===null)return Prisma.DbNull;
  const encoded=JSON.stringify(value,(_key,v)=>{
    if(typeof v==='number'&&!Number.isFinite(v))throw new Error('Invalid JSON number');
    if(typeof v==='function'||typeof v==='symbol'||typeof v==='bigint')throw new Error('Invalid JSON value');
    return v;
  });
  if(encoded===undefined)throw new Error('Invalid JSON value');
  return JSON.parse(encoded) as Prisma.InputJsonValue;
}
