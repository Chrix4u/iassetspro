import {prepareCommercialAppend} from './vendor-commercial-append';
import type {CommercialEvent,commercialCustomerView} from './vendor-commercial-journal';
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
