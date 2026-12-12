import {prepareCommercialAppend} from './vendor-commercial-append';
import {commercialCustomerView,type CommercialEvent} from './vendor-commercial-journal';
import {canInspectCustomer,type VendorConsoleOperator} from './vendor-console-operators';

type Invoice=ReturnType<typeof commercialCustomerView>['invoices'][number];
const identifier=(value:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(value);
export const mayPrepareCommercialRequest=(operator:VendorConsoleOperator,customerId:string)=>canInspectCustomer(operator,customerId)&&operator.commercialCustomers?.includes(customerId)===true&&operator.commercialRequestCustomers?.includes(customerId)===true;

/** A proposed journal event only; never an approval, payment instruction, or ledger write. */
export function prepareSettlementDraft(journal:unknown,customers:ReadonlySet<string>,operator:VendorConsoleOperator,invoice:Invoice,form:URLSearchParams,now=new Date()){
 if(!mayPrepareCommercialRequest(operator,invoice.customerId)||!customers.has(invoice.customerId))throw new Error('Commercial requester required');
 const fields=['kind','eventId','reference','paymentReference','amount','requestReference'];
 if([...form.keys()].some(k=>!fields.includes(k))||fields.some(k=>form.getAll(k).length!==1))throw new Error('Exact settlement draft fields required');
 const kind=form.get('kind')!,id=form.get('eventId')!,reference=form.get('reference')!,paymentReference=form.get('paymentReference')!,amount=form.get('amount')!,requestReference=form.get('requestReference')!;
 if((kind!=='payment'&&kind!=='refund')||![id,reference,requestReference].every(identifier)||!(kind==='refund'?identifier(paymentReference):paymentReference==='')||!/^\d{1,11}(?:\.\d{1,2})?$/.test(amount))throw new Error('Invalid draft fields');
 const [whole,decimal='']=amount.split('.');
 const minor=Number(whole)*100+Number(decimal.padEnd(2,'0'));
 if(!Number.isSafeInteger(minor)||minor<=0||minor>1e12)throw new Error('Invalid settlement amount');
 const base={id,at:now.toISOString(),actor:operator.id,customerId:invoice.customerId,invoiceId:invoice.id,reference,currency:invoice.currency,amount:minor};
 const event:CommercialEvent=kind==='payment'?{...base,kind}:{...base,kind,paymentReference};
 const baseline=Buffer.from(JSON.stringify(journal,null,2)+'\n');
 const {impact}=prepareCommercialAppend(baseline,event,customers,operator.id,requestReference,now);
 return {version:1,draftOnly:true,status:'unsigned' as const,requestedBy:operator.id,requestReference,event,observedImpact:impact,providerVerificationPerformed:false};
}

export const mayPrepareCatalog=(operator:VendorConsoleOperator)=>operator.customers==='all'&&operator.commercialCatalog===true&&!!operator.commercialCustomers?.length;
export type BillingDraftKind='price'|'subscription'|'invoice';
export function billingDraftOptions(journal:unknown,customers:ReadonlySet<string>,operator:VendorConsoleOperator,customerId:string|null,now=new Date()){
 if(customerId===null?!mayPrepareCatalog(operator):!customers.has(customerId)||!mayPrepareCommercialRequest(operator,customerId))throw new Error('Commercial draft scope required');
 const view=commercialCustomerView(journal,customers,customerId===null?'all':[customerId],now);
 return {prices:mayPrepareCatalog(operator)?commercialCustomerView(journal,customers,'all',now).prices:view.prices,subscriptions:customerId===null?[]:view.subscriptions.filter(s=>!view.invoices.some(i=>i.subscriptionId===s.subscriptionId))};
}
export function prepareBillingDraft(journal:unknown,customers:ReadonlySet<string>,operator:VendorConsoleOperator,kind:BillingDraftKind,customerId:string|null,form:URLSearchParams,now=new Date()){
 if((kind==='price')!==(customerId===null))throw new Error('Invalid draft target');
 const options=billingDraftOptions(journal,customers,operator,customerId,now);
 const fields=['eventId','requestReference',...(kind==='price'?['packageId','priceId','currency','amount','modules']:kind==='subscription'?['subscriptionId','priceId','startsAt','endsAt']:['subscriptionId','invoiceId','dueAt'])];
 if([...form.keys()].some(k=>!fields.includes(k))||fields.some(k=>form.getAll(k).length!==1))throw new Error('Exact billing fields required');
 const get=(k:string)=>form.get(k)!;
 const requestReference=get('requestReference'),id=get('eventId');
 if(!identifier(requestReference)||!identifier(id))throw new Error('Invalid request identity');
 const date=(key:string)=>{const v=get(key);if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw new Error('UTC date required');const iso=new Date(v+'T00:00:00.000Z').toISOString();if(iso.slice(0,10)!==v)throw new Error('Invalid date');return iso;};
 const base={id,at:now.toISOString(),actor:operator.id};
 let event:CommercialEvent;
 if(kind==='price'){
  const value=get('amount'),currency=get('currency');
  if(!/^\d{1,11}(?:\.\d{1,2})?$/.test(value)||!(currency==='GHS'||currency==='USD'||currency==='EUR'||currency==='GBP'))throw new Error('Invalid price');
  const [whole,decimal='']=value.split('.');
  event={...base,kind,packageId:get('packageId'),priceId:get('priceId'),currency,amount:Number(whole)*100+Number(decimal.padEnd(2,'0')),modules:get('modules').split(',').map(m=>m.trim())};
 }else if(kind==='subscription'&&customerId){
  if(!options.prices.some(p=>p.priceId===get('priceId')))throw new Error('Price outside authorized catalog');
  event={...base,kind,customerId,subscriptionId:get('subscriptionId'),priceId:get('priceId'),startsAt:date('startsAt'),endsAt:date('endsAt')};
 }else if(kind==='invoice'&&customerId){
  if(!options.subscriptions.some(s=>s.subscriptionId===get('subscriptionId')))throw new Error('Subscription outside authorized uninvoiced terms');
  event={...base,kind,customerId,subscriptionId:get('subscriptionId'),invoiceId:get('invoiceId'),dueAt:date('dueAt')};
 }else throw new Error('Invalid billing draft');
 const {impact}=prepareCommercialAppend(Buffer.from(JSON.stringify(journal,null,2)+'\n'),event,customers,operator.id,requestReference,now);
 return {version:1,draftOnly:true,status:'unsigned' as const,requestedBy:operator.id,requestReference,event,observedImpact:impact,providerVerificationPerformed:false};
}
