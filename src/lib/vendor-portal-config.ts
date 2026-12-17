import {parsePortalOwnerPolicy,portalPolicyRoot} from './vendor-integrated-owner';
import {readBrokerFile} from './vendor-owner-broker-files';
import {parseVendorRegistry} from './vendor-customer-registry';
import {parseInspectionEndpoints} from './vendor-inspection-target';
import {createOwnerPasswordStore} from './vendor-owner-password-store';
import {parseConsoleOperators,canInspectCustomer} from './vendor-console-operators';
import {readProtectedReceipt} from './vendor-protected-receipt';

export const consoleRoot='/var/lib/iassetspro-portal-auth';
export const portalCustomer='gtp';
export function portalConfiguration(uid:number,viewUid?:number){
 if(!Number.isSafeInteger(uid)||uid<=0)throw Error('Dedicated operator uid required');
 const read=(name:string)=>JSON.parse(readBrokerFile(portalPolicyRoot+'/'+portalCustomer,name,0,0o750,0o640,262144).toString('utf8'));
 const customers=parseVendorRegistry(read('registry.json')),customer=customers.find(x=>x.id===portalCustomer);
 const target=parseInspectionEndpoints(read('inspection-endpoints.json'),customers).get(portalCustomer);
 if(!customer||!target||target.database!==customer.database||customer.profile!=='full'||customer.environment!=='production')throw Error('Unreviewed installation');
 const passwords=createOwnerPasswordStore(consoleRoot+'/passwords',uid,()=>parseConsoleOperators(JSON.parse(readBrokerFile(consoleRoot,'operators.json',uid,0o700,0o600,262144).toString('utf8'))));
 function current(){
  const config=read('policy.json'),operator=passwords.operators().find(o=>o.id===config.ownerId);
  if(!operator||!canInspectCustomer(operator,portalCustomer))throw Error('Owner not commissioned');
  const policy=parsePortalOwnerPolicy(config,operator);
  if(Object.keys(policy.customers).length!==1||!policy.customers[portalCustomer]||policy.customers[portalCustomer]!==operator.requesterActors?.[portalCustomer])throw Error('Owner scope changed');
  return {operator,policy};
 }
 current();
 return {customer,target,current,passwords,receipt:(id:string)=>readProtectedReceipt('/var/lib/iassetspro-vendor-console/requests',viewUid??0,id)};
}
