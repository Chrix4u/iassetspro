import type { VendorCustomer } from './vendor-customer-registry';
export type InspectionEndpoint={customerId:string;host:string;port:number;database:string;user:string};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,63}$/.test(v);
const hostname=(v:unknown):v is string=>typeof v==='string'&&v.length<=253&&v.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s));
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function parseInspectionEndpoints(raw:unknown,customers:VendorCustomer[]):Map<string,InspectionEndpoint>{
 if(!object(raw)||Object.keys(raw).length!==2||raw.version!==1||!Array.isArray(raw.endpoints)||raw.endpoints.length!==customers.length)throw new Error('Exact inspection endpoint inventory required');
 const endpoints=new Map<string,InspectionEndpoint>();
 for(const row of raw.endpoints){
  if(!object(row)||Object.keys(row).length!==5||!id(row.customerId)||!hostname(row.host)||typeof row.port!=='number'||!Number.isInteger(row.port)||row.port<1||row.port>65535||!id(row.database)||!id(row.user)||endpoints.has(row.customerId))throw new Error('Invalid inspection endpoint');
  const customer=customers.find(c=>c.id===row.customerId);if(!customer||customer.database!==row.database)throw new Error('Inspection endpoint customer mismatch');
  endpoints.set(row.customerId,{customerId:row.customerId,host:row.host,port:row.port,database:row.database,user:row.user});
 }
 return endpoints;
}
export function verifyInspectionConnection(raw:string,endpoint:InspectionEndpoint){
 const url=new URL(raw);
 if(!['postgresql:','postgres:'].includes(url.protocol)||url.hostname!==endpoint.host||Number(url.port||5432)!==endpoint.port||decodeURIComponent(url.pathname.slice(1))!==endpoint.database||decodeURIComponent(url.username)!==endpoint.user||!url.password||url.hash)throw new Error('Inspection connection target mismatch');
 const permitted=new Set(['schema','sslmode']);
 if([...url.searchParams.keys()].some(k=>!permitted.has(k)||url.searchParams.getAll(k).length!==1)||url.searchParams.has('schema')&&url.searchParams.get('schema')!=='public')throw new Error('Inspection connection overrides prohibited');
 const ssl=url.searchParams.get('sslmode');
 if(endpoint.host==='127.0.0.1'||endpoint.host==='localhost'){if(ssl&&ssl!=='verify-full'&&ssl!=='disable')throw new Error('Unsupported local TLS mode');}
 else if(ssl!=='verify-full')throw new Error('Remote inspection requires verified TLS');
 return raw;
}
