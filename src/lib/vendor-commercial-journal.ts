/** Independent vendor commercial journal. Amounts are integer minor units; never derive payment from entitlement. */
type Currency='GHS'|'USD'|'EUR'|'GBP';
type Base={id:string;at:string;actor:string};
export type CommercialEvent=Base&(
 {kind:'price';packageId:string;priceId:string;currency:Currency;amount:number;modules:string[]}
 |{kind:'subscription';customerId:string;subscriptionId:string;priceId:string;startsAt:string;endsAt:string}
 |{kind:'invoice';customerId:string;subscriptionId:string;invoiceId:string;dueAt:string}
 |{kind:'payment';customerId:string;invoiceId:string;reference:string;currency:Currency;amount:number}
 |{kind:'refund';customerId:string;invoiceId:string;paymentReference:string;reference:string;currency:Currency;amount:number}
);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const date=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=1e12;
const currency=(x:unknown):x is Currency=>['GHS','USD','EUR','GBP'].includes(x as string);
function parse(raw:unknown):CommercialEvent{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid commercial event');
 const e=raw as Record<string,unknown>;
 const fields=(keys:string[])=>Object.keys(e).length===keys.length+4&&keys.every(k=>Object.hasOwn(e,k));
 if(!id(e.id)||!id(e.actor)||!date(e.at))throw new Error('Event identity and timestamp required');
 switch(e.kind){
 case 'price':if(fields(['packageId','priceId','currency','amount','modules'])&&id(e.packageId)&&id(e.priceId)&&currency(e.currency)&&amount(e.amount)&&Array.isArray(e.modules)&&e.modules.length>0&&e.modules.length<=100&&e.modules.every(x=>typeof x==='string'&&/^[a-z][a-z0-9_]{0,63}$/.test(x))&&new Set(e.modules).size===e.modules.length)return e as CommercialEvent;break;
 case 'subscription':if(fields(['customerId','subscriptionId','priceId','startsAt','endsAt'])&&id(e.customerId)&&id(e.subscriptionId)&&id(e.priceId)&&date(e.startsAt)&&date(e.endsAt)&&e.startsAt<e.endsAt)return e as CommercialEvent;break;
 case 'invoice':if(fields(['customerId','subscriptionId','invoiceId','dueAt'])&&id(e.customerId)&&id(e.subscriptionId)&&id(e.invoiceId)&&date(e.dueAt)&&e.dueAt>=e.at)return e as CommercialEvent;break;
 case 'payment':if(fields(['customerId','invoiceId','reference','currency','amount'])&&id(e.customerId)&&id(e.invoiceId)&&id(e.reference)&&currency(e.currency)&&amount(e.amount))return e as CommercialEvent;break;
 case 'refund':if(fields(['customerId','invoiceId','paymentReference','reference','currency','amount'])&&id(e.customerId)&&id(e.invoiceId)&&id(e.paymentReference)&&id(e.reference)&&currency(e.currency)&&amount(e.amount))return e as CommercialEvent;break;
 }
 throw new Error('Invalid commercial event fields');
}
type Price=Extract<CommercialEvent,{kind:'price'}>;
type Subscription=Extract<CommercialEvent,{kind:'subscription'}>;
type Invoice={id:string;customerId:string;subscriptionId:string;currency:Currency;amount:number;paid:number;refunded:number;dueAt:string};
type Payment={invoiceId:string;eventId:string;amount:number;refunded:number};
export type RecordedSettlement={eventId:string;at:string;kind:'payment'|'refund';customerId:string;invoiceId:string;currency:Currency;amount:number;linkedPaymentEventId:string|null};
export function projectCommercialJournal(raw:unknown,customerIds:ReadonlySet<string>,asOf=new Date()){
 if(!Array.isArray(raw)||raw.length>10000||!Number.isFinite(asOf.getTime()))throw new Error('Invalid commercial journal');
 const events=new Set<string>(),refs=new Set<string>(),prices=new Map<string,Price>(),subs=new Map<string,Subscription>(),invoices=new Map<string,Invoice>(),payments=new Map<string,Payment>();
 const settlements:RecordedSettlement[]=[];
 let last='';
 for(const item of raw){
  const e=parse(item);
  if(events.has(e.id)||e.at<last||Date.parse(e.at)>asOf.getTime())throw new Error('Duplicate or out-of-order commercial event');
  last=e.at;events.add(e.id);
  if('customerId' in e&&!customerIds.has(e.customerId))throw new Error('Unknown customer');
  if(e.kind==='price'){
   if(prices.has(e.priceId))throw new Error('Immutable price version already exists');
   prices.set(e.priceId,e);continue;
  }
  if(e.kind==='subscription'){
   if(subs.has(e.subscriptionId)||!prices.has(e.priceId)||[...subs.values()].some(s=>s.customerId===e.customerId&&prices.get(s.priceId)!.packageId===prices.get(e.priceId)!.packageId&&s.startsAt<e.endsAt&&e.startsAt<s.endsAt))throw new Error('Unknown price or overlapping subscription');
   subs.set(e.subscriptionId,e);continue;
  }
  if(e.kind==='invoice'){
   const s=subs.get(e.subscriptionId);
   if(!s||s.customerId!==e.customerId||invoices.has(e.invoiceId)||[...invoices.values()].some(i=>i.subscriptionId===s.subscriptionId))throw new Error('Invoice target mismatch or already invoiced');
   const p=prices.get(s.priceId)!;
   invoices.set(e.invoiceId,{id:e.invoiceId,customerId:e.customerId,subscriptionId:s.subscriptionId,currency:p.currency,amount:p.amount,paid:0,refunded:0,dueAt:e.dueAt});continue;
  }
  const i=invoices.get(e.invoiceId);
  if(!i||i.customerId!==e.customerId||i.currency!==e.currency||refs.has(e.reference))throw new Error('Settlement target, currency or reference mismatch');
  if(e.kind==='payment'){
   if(e.amount>i.amount-i.paid+i.refunded)throw new Error('Payment exceeds outstanding amount');
   i.paid+=e.amount;payments.set(e.reference,{invoiceId:i.id,eventId:e.id,amount:e.amount,refunded:0});
   settlements.push({eventId:e.id,at:e.at,kind:'payment',customerId:e.customerId,invoiceId:i.id,currency:e.currency,amount:e.amount,linkedPaymentEventId:null});
  }else{
   const p=payments.get(e.paymentReference);
   if(!p||p.invoiceId!==i.id||e.amount>p.amount-p.refunded)throw new Error('Refund exceeds linked payment');
   p.refunded+=e.amount;i.refunded+=e.amount;
   settlements.push({eventId:e.id,at:e.at,kind:'refund',customerId:e.customerId,invoiceId:i.id,currency:e.currency,amount:e.amount,linkedPaymentEventId:p.eventId});
  }
  if(!Number.isSafeInteger(i.paid)||!Number.isSafeInteger(i.refunded))throw new Error('Settlement exceeds safe integer');
  refs.add(e.reference);
 }
 return {settlements,prices:[...prices.values()],subscriptions:[...subs.values()].map(s=>({...s,status:asOf.toISOString()<s.startsAt?'scheduled':asOf.toISOString()>=s.endsAt?'expired':'active'})),invoices:[...invoices.values()].map(i=>({...i,outstanding:i.amount-i.paid+i.refunded,status:i.paid-i.refunded===i.amount?'paid':Date.parse(i.dueAt)<asOf.getTime()?'overdue':i.paid-i.refunded>0?'partial':'open'}))};
}
export function commercialCustomerView(journal:unknown,customerIds:ReadonlySet<string>,allowed:'all'|readonly string[],now=new Date()){
 const p=projectCommercialJournal(journal,customerIds,now),visible=(id:string)=>allowed==='all'||allowed.includes(id);
 return {settlements:p.settlements.filter(s=>visible(s.customerId)),subscriptions:p.subscriptions.filter(s=>visible(s.customerId)),invoices:p.invoices.filter(i=>visible(i.customerId)),prices:p.prices.filter(pv=>allowed==='all'||p.subscriptions.some(s=>visible(s.customerId)&&s.priceId===pv.priceId)).map(({priceId,packageId,amount,currency,modules})=>({priceId,packageId,amount,currency,modules}))};
}


/** Totals cover only recorded settlements in the scoped projection; never mix currencies. */
export function commercialPortfolio(view:ReturnType<typeof commercialCustomerView>,now=new Date()){
 if(!Number.isFinite(now.getTime()))throw new Error('Valid observation time required');
 const totals=new Map<Currency,{currency:Currency;invoiced:bigint;paid:bigint;refunded:bigint;outstanding:bigint}>();
 for(const i of view.invoices){
  const t=totals.get(i.currency)??{currency:i.currency,invoiced:BigInt(0),paid:BigInt(0),refunded:BigInt(0),outstanding:BigInt(0)};
  t.invoiced+=BigInt(i.amount);t.paid+=BigInt(i.paid);t.refunded+=BigInt(i.refunded);t.outstanding+=BigInt(i.outstanding);totals.set(i.currency,t);
 }
 // A later term of the same package is the evidence of renewal. A different package is not.
 const packages=new Map(view.prices.map(p=>[p.priceId,p.packageId]));
 const limit=now.getTime()+30*86400000;
 const renewals=view.subscriptions.filter(s=>s.status==='active'&&Date.parse(s.endsAt)<=limit&&!view.subscriptions.some(t=>t.subscriptionId!==s.subscriptionId&&t.customerId===s.customerId&&packages.get(t.priceId)===packages.get(s.priceId)&&Date.parse(t.startsAt)===Date.parse(s.endsAt)&&t.status==='scheduled')).sort((a,b)=>a.endsAt.localeCompare(b.endsAt));
 return {totals:[...totals.values()].sort((a,b)=>a.currency.localeCompare(b.currency)).map(t=>({currency:t.currency,invoiced:t.invoiced.toString(),paid:t.paid.toString(),refunded:t.refunded.toString(),netReceived:(t.paid-t.refunded).toString(),outstanding:t.outstanding.toString()})),renewals};
}
export function formatMinorUnits(value:string){
 if(!/^\d+$/.test(value))throw new Error('Nonnegative minor units required');
 const v=value.padStart(3,'0');return v.slice(0,-2)+'.'+v.slice(-2);
}
