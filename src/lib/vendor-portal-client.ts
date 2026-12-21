import type {PortalOwnerReview} from './vendor-integrated-owner';

import type {RequestReceipt} from './vendor-request-ledger';
export type PortalContext={customerId:string;requestId:string;ownerId:string;sessionBinding:string};
export type PortalCommand=PortalContext&({action:'begin'}|{action:'confirm';challengeId:string;reviewFingerprint:string;confirmed:boolean;factor:string});
export type PortalResult={state:'review';item:PortalOwnerReview;retry?:boolean}|{state:'pending'|'blocked'};
export type PortalClient={customerId:string;send:(command:PortalCommand,receipt:RequestReceipt)=>Promise<PortalResult>};
