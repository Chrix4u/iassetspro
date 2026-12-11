import {createHash} from 'node:crypto';
import {projectCommercialJournal,type CommercialEvent} from './vendor-commercial-journal';

type Settlement=Extract<CommercialEvent,{kind:'payment'|'refund'}>;
type StatementRow={kind:'payment'|'refund';reference:string;customerId:string;invoiceId:string;currency:'GHS'|'USD'|'EUR'|'GBP';amount:number;settledAt:string;paymentReference?:string};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const timestamp=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const exact=(o:Record<string,unknown>,keys:string[])=>Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const LIMIT=16*1024*1024;
function parseStatement(raw:unknown,customers:ReadonlySet<string>,now:Date){
 if(!object(raw)||!exact(raw,['version','provider','accountReference','statementReference','exportedAt','entries'])||raw.version!==1||!id(raw.provider)||!id(raw.accountReference)||!id(raw.statementReference)||!timestamp(raw.exportedAt)||Date.parse(raw.exportedAt)>now.getTime()||!Array.isArray(raw.entries)||raw.entries.length>10000)throw new Error('Invalid normalized settlement statement');
 const refs=new Set<string>();
 const entries=raw.entries.map((row:unknown):StatementRow=>{
  if(!object(row)||!(row.kind==='payment'||row.kind==='refund')||!exact(row,['kind','reference','customerId','invoiceId','currency','amount','settledAt',...(row.kind==='refund'?['paymentReference']:[])])||!id(row.reference)||refs.has(row.reference)||!id(row.customerId)||!customers.has(row.customerId)||!id(row.invoiceId)||typeof row.currency!=='string'||!['GHS','USD','EUR','GBP'].includes(row.currency)||typeof row.amount!=='number'||!Number.isSafeInteger(row.amount)||row.amount<=0||row.amount>1e12||!timestamp(row.settledAt)||Date.parse(row.settledAt)>Date.parse(raw.exportedAt as string)||row.kind==='refund'&&(!id(row.paymentReference)||row.paymentReference===row.reference))throw new Error('Invalid or duplicate normalized settlement row');
  refs.add(row.reference);return row as StatementRow;
 });
 return {provider:raw.provider,accountReference:raw.accountReference,statementReference:raw.statementReference,exportedAt:raw.exportedAt,entries};
}
type State='consistent_with_supplied_statement'|'not_in_supplied_statement'|'not_recorded_in_journal'|'conflict';
const fields=['kind','customerId','invoiceId','currency','amount','paymentReference'] as const;
/** Exact comparison, not provider authentication. Journal reference selection is explicitly reviewed. */
export function reconcileCommercialSettlements(journalBytes:Buffer,statementBytes:Buffer,policy:unknown,customers:ReadonlySet<string>,now=new Date()){
 if(!Number.isFinite(now.getTime())||journalBytes.length>LIMIT||statementBytes.length>LIMIT)throw new Error('Invalid reconciliation input');
 const journal:unknown=JSON.parse(journalBytes.toString('utf8'));
 projectCommercialJournal(journal,customers,now);
 const statement=parseStatement(JSON.parse(statementBytes.toString('utf8')),customers,now);
 if(!object(policy)||!exact(policy,['version','provider','accountReference','statementReference','journalReferences'])||policy.version!==1||policy.provider!==statement.provider||policy.accountReference!==statement.accountReference||policy.statementReference!==statement.statementReference||!Array.isArray(policy.journalReferences)||policy.journalReferences.length>10000||!policy.journalReferences.every(id)||new Set(policy.journalReferences).size!==policy.journalReferences.length)throw new Error('Explicit reviewed account, statement and journal references required');
 const events=new Map((journal as CommercialEvent[]).filter((e):e is Settlement=>e.kind==='payment'||e.kind==='refund').map(e=>[e.reference,e]));
 const source=new Map(statement.entries.map(e=>[e.reference,e]));
 const selected=new Set<string>(policy.journalReferences);
 for(const ref of selected)if(!events.has(ref))throw new Error('Selected journal reference not found');
 const rows:{reference:string;state:State;differences:string[]}[]=[];
 for(const ref of [...selected].sort()){
  const event=events.get(ref)!,record=source.get(ref);
  if(!record){rows.push({reference:ref,state:'not_in_supplied_statement',differences:[]});continue;}
  const normalized={...event,paymentReference:event.kind==='refund'?event.paymentReference:undefined};
  const differences=fields.filter(f=>normalized[f]!==record[f]);
  rows.push({reference:ref,state:differences.length?'conflict':'consistent_with_supplied_statement',differences:[...differences]});
 }
 for(const ref of [...source.keys()].sort())if(!selected.has(ref))rows.push({reference:ref,state:events.has(ref)?'conflict':'not_recorded_in_journal',differences:events.has(ref)?['journal_reference_not_selected']:[]});
 const counts={consistent:0,notInStatement:0,notRecorded:0,conflicts:0};
 for(const row of rows){if(row.state==='consistent_with_supplied_statement')counts.consistent++;else if(row.state==='not_in_supplied_statement')counts.notInStatement++;else if(row.state==='not_recorded_in_journal')counts.notRecorded++;else counts.conflicts++;}
 return {version:1,observedAt:now.toISOString(),provider:statement.provider,accountReference:statement.accountReference,statementReference:statement.statementReference,exportedAt:statement.exportedAt,journalSha256:sha(journalBytes),statementSha256:sha(statementBytes),selectionSha256:sha(Buffer.from(JSON.stringify([...selected].sort()))),status:rows.length===0?'no_evidence':counts.notInStatement||counts.notRecorded||counts.conflicts?'attention_required':'consistent_with_supplied_statement',providerAuthenticated:false,changesApplied:false,counts,rows};
}
