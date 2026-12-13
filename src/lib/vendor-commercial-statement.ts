import {commercialPortfolio,formatMinorUnits,type commercialCustomerView} from './vendor-commercial-journal';
/** CSV from the already validated and authorized projection, not the raw journal. */
function cell(value:string|number){
 const s=String(value);
 // Prevent spreadsheet formula interpretation even for identifiers beginning with a hyphen.
 const safe=/^[\s]*[=+\-@\t\r\n]/.test(s)?"'"+s:s;
 return '"'+safe.replace(/"/g,'""')+'"';
}
export function commercialInvoiceStatement(view:ReturnType<typeof commercialCustomerView>,now=new Date()){
 if(!Number.isFinite(now.getTime()))throw new Error('Valid observation required');
 const observed=now.toISOString();
 const header=['observed_at_utc','customer_id','invoice_id','subscription_id','currency','invoiced','recorded_receipts','recorded_refunds','net_recorded_receipts','outstanding','due_at_utc','status','settlement_evidence'];
 const rows=view.invoices.slice().sort((a,b)=>a.customerId.localeCompare(b.customerId)||a.id.localeCompare(b.id)).map(i=>[observed,i.customerId,i.id,i.subscriptionId,i.currency,formatMinorUnits(String(i.amount)),formatMinorUnits(String(i.paid)),formatMinorUnits(String(i.refunded)),formatMinorUnits(String(i.paid-i.refunded)),formatMinorUnits(String(i.outstanding)),i.dueAt,i.status,'operator_recorded_not_provider_verified']);
 return [header,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}

/** Recorded movements only; no actors, raw provider references or inferred payment status. */
export function commercialSettlementStatement(view:ReturnType<typeof commercialCustomerView>,now=new Date()){
 if(!Number.isFinite(now.getTime()))throw new Error('Valid observation required');
 const header=['observed_at_utc','recorded_at_utc','customer_id','invoice_id','event_id','kind','linked_payment_event_id','currency','amount','settlement_evidence'];
 const rows=view.settlements.map(s=>[now.toISOString(),s.at,s.customerId,s.invoiceId,s.eventId,s.kind,s.linkedPaymentEventId??'',s.currency,formatMinorUnits(String(s.amount)),'operator_recorded_not_provider_verified']);
 return [header,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}

/** Complete, scoped renewal follow-up candidates. This report does not contact customers. */
export function commercialRenewalStatement(view:ReturnType<typeof commercialCustomerView>,now=new Date()){
 const candidates=commercialPortfolio(view,now).renewals;
 const header=['observed_at_utc','customer_id','subscription_id','package_id','price_version','current_term_ends_utc','days_remaining','followup_status'];
 const rows=candidates.map(s=>{
  const price=view.prices.find(p=>p.priceId===s.priceId);if(!price)throw new Error('Missing renewal price evidence');
  return [now.toISOString(),s.customerId,s.subscriptionId,price.packageId,s.priceId,s.endsAt,Math.ceil((Date.parse(s.endsAt)-now.getTime())/86400000),'review_required_not_sent'];
 });
 return [header,...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
