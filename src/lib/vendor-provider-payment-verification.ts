/** Read-only verification of reviewed invoice payments. No payment initiation, ledger append, or license changes. */
import {createHash} from 'node:crypto';
import {projectCommercialJournal,type CommercialEvent} from './vendor-commercial-journal';
type Currency='GHS'|'USD'|'EUR'|'GBP';
type Provider='hubtel'|'paystack'|'flutterwave';
type Expectation={version:1;provider:Provider;environment:'test'|'live';customerId:string;invoiceId:string;reference:string;currency:Currency;amountMinor:number;approvalReference:string};
type Credentials={provider:'paystack';secret:string}|{provider:'flutterwave';secret:string;accountId:number}|{provider:'hubtel';apiId:string;apiKey:string;accountNumber:string};
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const secret=(v:unknown):v is string=>typeof v==='string'&&v.length>=8&&v.length<=512&&/^[!-~]+$/.test(v)&&!v.includes(':');
const providers=['hubtel','paystack','flutterwave'];
const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
function parseExpectation(raw:unknown):Expectation{
 if(!rec(raw)||!exact(raw,['version','provider','environment','customerId','invoiceId','reference','currency','amountMinor','approvalReference'])||raw.version!==1||typeof raw.provider!=='string'||!providers.includes(raw.provider)||typeof raw.environment!=='string'||!['test','live'].includes(raw.environment)||![raw.customerId,raw.invoiceId,raw.reference,raw.approvalReference].every(id)||typeof raw.currency!=='string'||!['GHS','USD','EUR','GBP'].includes(raw.currency)||typeof raw.amountMinor!=='number'||!Number.isSafeInteger(raw.amountMinor)||raw.amountMinor<1||raw.amountMinor>1e12)throw new Error('Reviewed payment expectation required');
 return raw as Expectation;
}
function parseCredentials(raw:unknown,e:Expectation):Credentials{
 if(!rec(raw)||raw.provider!==e.provider)throw new Error('Reviewed provider configuration required');
 if(raw.provider==='paystack'&&exact(raw,['provider','secret'])&&secret(raw.secret)&&raw.secret.startsWith('sk_'+e.environment+'_'))return raw as Credentials;
 if(raw.provider==='flutterwave'&&exact(raw,['provider','secret','accountId'])&&secret(raw.secret)&&typeof raw.accountId==='number'&&Number.isSafeInteger(raw.accountId)&&raw.accountId>0)return raw as Credentials;
 if(raw.provider==='hubtel'&&exact(raw,['provider','apiId','apiKey','accountNumber'])&&secret(raw.apiId)&&secret(raw.apiKey)&&typeof raw.accountNumber==='string'&&/^[0-9]{1,20}$/.test(raw.accountNumber)&&e.currency==='GHS')return raw as Credentials;
 throw new Error('Invalid provider configuration');
}
function majorToMinor(v:unknown){
 if(typeof v!=='number'||!Number.isFinite(v)||v<=0)return null;
 const s=String(v);if(!/^\d+(?:\.\d{1,2})?$/.test(s))return null;
 const [a,b='']=s.split('.'),n=Number(a+b.padEnd(2,'0'));return Number.isSafeInteger(n)&&n<=1e12?n:null;
}
export function reviewProviderPayment(journal:Buffer,raw:unknown,customers:ReadonlySet<string>,now=new Date()){
 if(!Number.isFinite(now.getTime())||journal.length>16*1024*1024)throw new Error('Journal capacity exceeded');
 const expectation=parseExpectation(raw),events:unknown=JSON.parse(journal.toString('utf8')),view=projectCommercialJournal(events,customers,now);
 const i=view.invoices.find(i=>i.id===expectation.invoiceId&&i.customerId===expectation.customerId);
 if(!i||i.currency!==expectation.currency||i.outstanding<expectation.amountMinor||(events as CommercialEvent[]).some(e=>'reference' in e&&e.reference===expectation.reference))throw new Error('Invoice or reference not eligible for reviewed payment lookup');
 return {expectation,journalSha256:sha(journal),expectationSha256:sha(JSON.stringify(expectation))};
}
function requestFor(e:Expectation,c:Credentials){
 if(c.provider==='paystack')return {url:'https://api.paystack.co/transaction/verify/'+encodeURIComponent(e.reference),authorization:'Bearer '+c.secret};
 if(c.provider==='flutterwave')return {url:'https://api.flutterwave.com/v3/transactions/verify_by_reference?'+new URLSearchParams({tx_ref:e.reference}).toString(),authorization:'Bearer '+c.secret};
 return {url:'https://api-txnstatus.hubtel.com/transactions/'+c.accountNumber+'/status?'+new URLSearchParams({clientReference:e.reference}).toString(),authorization:'Basic '+Buffer.from(c.apiId+':'+c.apiKey).toString('base64')};
}
function compare(raw:unknown,e:Expectation,c:Credentials){
 if(!rec(raw)||!rec(raw.data))return {status:'unconfirmed',differences:['response']};
 const d=raw.data,differences:string[]=[];
 if(c.provider==='paystack'){
  if(raw.status!==true||d.status!=='success')differences.push('status');
  if(d.reference!==e.reference)differences.push('reference');
  if(d.domain!==e.environment)differences.push('environment');
  if(d.currency!==e.currency)differences.push('currency');
  if(d.amount!==e.amountMinor)differences.push('amount');
 }else if(c.provider==='flutterwave'){
  if(raw.status!=='success'||d.status!=='successful')differences.push('status');
  if(d.tx_ref!==e.reference)differences.push('reference');
  if(d.account_id!==c.accountId)differences.push('account');
  if(d.currency!==e.currency)differences.push('currency');
  if(majorToMinor(d.amount)!==e.amountMinor)differences.push('amount');
 }else{
  if(raw.responseCode!=='0000'||d.status!=='Paid')differences.push('status');
  if(d.clientReference!==e.reference)differences.push('reference');
  // Null or omitted currency is not independent currency evidence.
  if(d.currencyCode!==e.currency)differences.push('currency');
  if(majorToMinor(d.amount)!==e.amountMinor)differences.push('amount');
 }
 return {status:differences.length?'unconfirmed':'matches_provider_response',differences};
}
type Transport=typeof fetch;
async function boundedJson(r:Response){
 if(r.status!==200||!r.body||!r.headers.get('content-type')?.toLowerCase().includes('application/json'))throw new Error('Invalid provider response');
 const reader=r.body.getReader(),parts:Uint8Array[]=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>131072)throw new Error('Provider response too large');parts.push(value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown;
}
export async function verifyReviewedProviderPayment(journal:Buffer,expectation:unknown,credentials:unknown,customers:ReadonlySet<string>,transport:Transport=fetch,now=new Date()){
 const reviewed=reviewProviderPayment(journal,expectation,customers,now),e=reviewed.expectation,c=parseCredentials(credentials,e),request=requestFor(e,c);
 const base={...reviewed,observedAt:now.toISOString(),environmentEvidence:c.provider==='paystack'?'provider_response':'operator_supplied_configuration',bankSettlementVerified:false,changesApplied:false};
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await transport(request.url,{method:'GET',headers:{Authorization:request.authorization,Accept:'application/json'},redirect:'error',cache:'no-store',signal:controller.signal});
  const raw=await boundedJson(response);
  return {...base,...compare(raw,e,c)};
 }catch{return {...base,status:'unavailable',differences:['provider_transport_or_response']};}
 finally{clearTimeout(timer);}
}
