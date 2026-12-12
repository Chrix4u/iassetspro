import type {commercialCustomerView} from './vendor-commercial-journal';
type View=ReturnType<typeof commercialCustomerView>;
export const agingBuckets=['not_due','1_30','31_60','61_90','over_90'] as const;
type Bucket=typeof agingBuckets[number];
export function receivableBucket(dueAt:string,now:Date):Bucket{
 const elapsed=now.getTime()-Date.parse(dueAt);
 if(!Number.isFinite(elapsed))throw new Error('Invalid observation time');
 if(elapsed<=0)return 'not_due';
 const days=Math.ceil(elapsed/86400000);
 return days<=30?'1_30':days<=60?'31_60':days<=90?'61_90':'over_90';
}
export function commercialAging(view:View,now:Date){
 if(!Number.isFinite(now.getTime()))throw new Error('Invalid observation time');
 const totals=new Map<string,Record<Bucket,bigint>>();
 for(const i of view.invoices){
  if(i.outstanding===0)continue;
  const row=totals.get(i.currency)??{not_due:BigInt(0),'1_30':BigInt(0),'31_60':BigInt(0),'61_90':BigInt(0),over_90:BigInt(0)};
  row[receivableBucket(i.dueAt,now)]+=BigInt(i.outstanding);totals.set(i.currency,row);
 }
 return [...totals.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([currency,values])=>({currency,amounts:agingBuckets.map(k=>values[k].toString()),total:agingBuckets.reduce((n,k)=>n+values[k],BigInt(0)).toString()}));
}
export function commercialInvoiceDetail(view:View,customerId:string,invoiceId:string,now:Date){
 const invoice=view.invoices.find(i=>i.customerId===customerId&&i.id===invoiceId);
 if(!invoice)return null;
 const subscription=view.subscriptions.find(s=>s.customerId===customerId&&s.subscriptionId===invoice.subscriptionId);
 const price=view.prices.find(p=>p.priceId===subscription?.priceId);
 if(!subscription||!price)throw new Error('Incomplete commercial evidence');
 return {invoice,subscription,price,settlements:view.settlements.filter(s=>s.customerId===customerId&&s.invoiceId===invoiceId),bucket:invoice.outstanding===0?null:receivableBucket(invoice.dueAt,now)};
}
export function commercialInvoicePage(view:View,offset:number){
 if(!Number.isSafeInteger(offset)||offset<0||offset%25!==0||offset>0&&offset>=view.invoices.length)throw new Error('Invalid invoice page');
 return {total:view.invoices.length,offset,rows:[...view.invoices].sort((a,b)=>a.dueAt.localeCompare(b.dueAt)||a.customerId.localeCompare(b.customerId)||a.id.localeCompare(b.id)).slice(offset,offset+25)};
}
