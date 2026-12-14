/** Dedicated preview process: no apply operation or owner authorization. */
import type {InspectionEndpoint} from './vendor-inspection-target';
export function verifyPreviewConnection(raw:string,endpoint:InspectionEndpoint,reviewedUser:string){
 const u=new URL(raw);
 if(!/^[A-Za-z0-9_-]{1,63}$/.test(reviewedUser)||reviewedUser===endpoint.user||
  !['postgresql:','postgres:'].includes(u.protocol)||u.hostname!==endpoint.host||Number(u.port||5432)!==endpoint.port||
  decodeURIComponent(u.pathname.slice(1))!==endpoint.database||decodeURIComponent(u.username)!==reviewedUser||!u.password||u.hash||
  [...u.searchParams.keys()].some(k=>!['schema','sslmode','sslrootcert'].includes(k)||u.searchParams.getAll(k).length!==1)||
  u.searchParams.has('schema')&&u.searchParams.get('schema')!=='public')throw new Error('Exact separate reviewed preview connection required');
 const local=endpoint.host==='127.0.0.1'||endpoint.host==='localhost';
 if(!local&&u.searchParams.get('sslmode')!=='verify-full'||local&&u.searchParams.has('sslmode')&&!['disable','verify-full'].includes(u.searchParams.get('sslmode')!))throw new Error('Verified preview transport required');
 return raw;
}
