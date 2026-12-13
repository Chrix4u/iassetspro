/** Static, non-mutating help for the separate authenticated vendor console. */
type VendorGuide={title:string;steps:string[];example:string;result:string};
const guides:Record<string,VendorGuide>={
 dashboard:{title:'Executive dashboard',steps:['Review the customer installations and available license indicators.','Open a customer installation or the License portfolio to inspect actual entitlements.','Investigate unavailable or expiring records before preparing an authorized action.'],example:'Example customer: DEMO-PLANT · Repairs license: expiring',result:'A scoped overview of customer and license status.'},
 customers:{title:'Customer installations',steps:['Search by registered customer code or hostname.','Choose the intended customer and inspect their module entitlements.','Open Licensing to prepare a request for that customer.'],example:'DEMO-PLANT → customer overview → Licensing',result:'The selected customer installation and its recorded entitlements.'},
 customer:{title:'Customer overview',steps:['Verify the installation code, hostname and scope.','Inspect licensed modules, activation and validity.','Use the available licensing or request-review links to prepare or inspect an authorized action.'],example:'Example customer · Repairs · Licensed · Active',result:'A customer-specific view of available entitlements.'},
 licenses:{title:'License portfolio',steps:['Review the scoped customer and module portfolio.','Inspect validity dates and identify modules requiring renewal.','Open the customer licensing workspace and prepare the appropriate request.'],example:'Repairs · Example expiry: 31 Dec 2027',result:'The recorded entitlement state; preparing a request does not change it.'},
 contracts:{title:'Contract references',steps:['Search by customer code, hostname, reference or description.','Select the correct existing reference and open its licensing workspace.','Use a generated request code only for a new request, not as evidence of a signed contract.'],example:'DEMO-PLANT-REQ-2027-EXAMPLE',result:'The chosen reference is prefilled in the customer licensing request.'},
 draft:{title:'Prepare license request',steps:['Confirm the intended customer and select an existing contract/reference or enter an authorized external reference.','Choose the modules and Grant, Extend expiry or Revoke action. For renewals, the existing start date is preserved.','Review the validity and module details, then save the unsigned request.','Follow independent approval and protected execution requirements before claiming a license has changed.'],example:'Customer: DEMO-PLANT · Module: Repairs · Action: Extend expiry',result:'An unsigned, saved request for review; not a granted or renewed license.'},
 requests:{title:'License requests',steps:['Locate the correct saved request by its recorded identity and reference.','Inspect its exact module changes and recorded execution status.','Follow the available review and approved execution workflow.'],example:'Example request · Repairs · Renewal · Not confirmed',result:'Recorded request history and separately verified execution evidence.'},
 review:{title:'Review license request',steps:['Verify the customer, contract reference, dates and exact module changes.','Check the available plan and recorded execution evidence.','Follow the independent approval process; never treat an unsigned request as applied.'],example:'Repairs renewal · Review required',result:'A reviewed request ready for its authorized next step.'},
 handoff:{title:'Signed approval handoff',steps:['Open the authorized saved request and confirm the exact target and plan.','Submit only the independently signed approval envelope, if the handoff feature is commissioned.','Check the recorded fingerprint and execution evidence.'],example:'Signed approval · Handoff recorded · Execution not confirmed',result:'A recorded verified handoff, not automatic license execution.'},
 commercial:{title:'Commercial workspace',steps:['Choose the authorized customer and inspect recorded subscriptions, invoices or settlements.','Use the available draft workflows to prepare approved commercial changes.','Review the evidence and independently confirm recorded outcomes.'],example:'Example invoice · Outstanding · Review required',result:'A scoped commercial record or draft, not proof of payment.'},
 invoice:{title:'Invoice details',steps:['Verify the customer, invoice identity, currency and recorded balance.','Review the settlement history and available evidence.','Prepare an authorized settlement request only when supported by actual evidence.'],example:'Example invoice · Amount due · Payment evidence pending',result:'The invoice and its recorded financial history.'},
 settlement:{title:'Prepare settlement request',steps:['Verify the selected invoice and the actual transaction evidence.','Enter only the authorized settlement details and review the draft.','Follow the protected approval and recording process.'],example:'Example payment · Evidence review required',result:'A settlement draft; it does not establish receipt of money.'},
 billing:{title:'Prepare billing request',steps:['Confirm the applicable customer or catalog scope.','Review the existing commercial terms and complete the authorized draft fields.','Submit for independent review and protected execution.'],example:'Example subscription or price · Draft',result:'A reviewed commercial draft, not an automatically applied change.'},
 security:{title:'Account security',steps:['Review the current account and available session or MFA status.','Use only the security actions actually available in the commissioned portal.','For unavailable password or recovery actions, contact the authorized infrastructure operator.'],example:'Account: your owner account · Session: current',result:'The current security state and authorized account controls.'}
};
export function vendorGuideForPath(path:string):VendorGuide|undefined{
 const p=path.split('?')[0];
 if(p==='/')return guides.customers;
 if(p==='/overview')return guides.dashboard;
 if(p==='/licensing')return guides.licenses;
 if(p==='/contracts')return guides.contracts;
 if(p==='/security')return guides.security;
 if(p==='/commercial')return guides.commercial;
 if(/^\/customer\/[\w-]+\/license-draft$/.test(p))return guides.draft;
 if(/^\/customer\/[\w-]+\/requests$/.test(p))return guides.requests;
 if(/^\/customer\/[\w-]+\/requests\/[\w-]+\/approval-handoff$/.test(p))return guides.handoff;
 if(/^\/customer\/[\w-]+\/requests\/[\w-]+(?:\/review)?$/.test(p))return guides.review;
 if(/^\/customer\/[\w-]+$/.test(p))return guides.customer;
 if(/^\/commercial\/customer\/[\w-]+\/invoice\/[\w-]+\/settlement-draft$/.test(p))return guides.settlement;
 if(/^\/commercial\/customer\/[\w-]+\/invoice\/[\w-]+$/.test(p))return guides.invoice;
 if(/^\/commercial\/(?:catalog\/price-draft|customer\/[\w-]+\/(?:subscription|invoice)-draft)$/.test(p))return guides.billing;
 return undefined;
}
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function vendorPageGuide(path:string){
 const g=vendorGuideForPath(path);if(!g)return '';
 return `<details class="panel" data-page-guide="vendor" style="margin-bottom:16px"><summary style="cursor:pointer;font-weight:650">Page Guide · ${escape(g.title)}</summary><div style="margin-top:14px;display:grid;gap:12px"><h2>How to use this page</h2><ol style="margin:0;padding-left:22px;line-height:1.65">${g.steps.map(s=>'<li>'+escape(s)+'</li>').join('')}</ol><figure style="margin:0;border:1px solid currentColor;border-radius:10px;padding:14px"><figcaption style="font-size:12px;opacity:.75">Illustrated training view · fictional example · not a screenshot</figcaption><p style="font-weight:650">${escape(g.title)}</p><div style="padding:10px;border:1px solid currentColor;border-radius:6px">${escape(g.example)}</div><p><strong>Expected result:</strong> ${escape(g.result)}</p></figure><p class="sub">Actual controls depend on permissions and commissioning. This guide never changes records.</p></div></details>`;
}
