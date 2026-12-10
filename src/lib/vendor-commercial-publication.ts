import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {projectCommercialJournal} from './vendor-commercial-journal';
const hash=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const max=16*1024*1024;
export function reviewCommercialPublication(owner:Buffer,published:Buffer,registry:Buffer,consoleRegistry:Buffer,customers:ReadonlySet<string>,reference:string,now=new Date()){
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(reference)||owner.length>max||published.length>max||!registry.equals(consoleRegistry))throw new Error('Exact owner and console registry and reviewed reference required');
 const source:unknown=JSON.parse(owner.toString('utf8')),baseline:unknown=JSON.parse(published.toString('utf8'));
 projectCommercialJournal(source,customers,now);projectCommercialJournal(baseline,customers,now);
 if(!Array.isArray(source)||!Array.isArray(baseline)||baseline.length>source.length||!baseline.every((e,i)=>isDeepStrictEqual(e,source[i])))throw new Error('Published ledger diverges from canonical append history');
 const body={version:1,reference,registrySha256:hash(registry),previousSha256:hash(published),ownerSha256:hash(owner),previousCount:baseline.length,eventCount:source.length};
 return {...body,reviewDigest:hash(JSON.stringify(body)),status:owner.equals(published)?'already_current':'publication_review'};
}
