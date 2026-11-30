// Only fixed, safe explanations cross the API boundary; never echo upstream messages.
export function geminiDiscoveryError(http:number,payload:unknown):{message:string;status:number}{
 const raw=(payload&&typeof payload==='object'?payload:{}) as {error?:{status?:unknown;message?:unknown;details?:unknown}};
 const e=raw.error;
 const details=Array.isArray(e?.details)?e.details:[];
 const reasons=details.flatMap(d=>d&&typeof d==='object'&&typeof d.reason==='string'?[d.reason]:[]);
 const has=(...values:string[])=>values.some(v=>reasons.includes(v));
 const msg=typeof e?.message==='string'?e.message:'';
 const prefix='Gemini credential is configured, but Google rejected model discovery. ';
 if(has('API_KEY_INVALID','API_KEY_EXPIRED','API_KEY_NOT_FOUND')||/api key not valid|api key expired/i.test(msg))
  return {message:prefix+'The API key is invalid or expired. Create or copy an active Gemini API key from Google AI Studio and replace it here.',status:400};
 if(e?.status==='FAILED_PRECONDITION'&&/location|region|country/i.test(msg))
  return {message:prefix+'Google reports a location eligibility issue. Verify the account country and server egress eligibility with Google. Do not bypass regional restrictions.',status:400};
 if(/free tier (?:is )?(?:not available|unavailable)|free-tier (?:is )?(?:not available|unavailable)/i.test(msg))
  return {message:prefix+'Google reports that this project is not eligible for the free tier. Check the project in AI Studio and Google account verification; contact Google support if eligibility is denied. Billing has not been enabled by iAssetsPro.',status:400};
 if(http===404)
  return {message:prefix+'The requested model or resource is not available to this project. Refresh the account model catalogue and test a current model; a listed model does not guarantee inference access.',status:400};
 if(has('API_KEY_SERVICE_BLOCKED','API_KEY_IP_ADDRESS_BLOCKED','API_KEY_HTTP_REFERRER_BLOCKED','SERVICE_DISABLED')||http===401||http===403)
  return {message:prefix+'Check project access, Gemini API enablement and key restrictions for the application server in Google AI Studio or Google Cloud.',status:400};
 if(e?.status==='FAILED_PRECONDITION')
  return {message:prefix+'Google reports an unmet prerequisite. Check the project’s free-tier eligibility, account verification and supported server region.',status:400};
 if(http===429)return {message:'Gemini model discovery is rate limited by Google. Your saved key is unchanged; retry later.',status:429};
 if(http>=500)return {message:'Google’s model discovery service is temporarily unavailable. Your saved key is unchanged; retry later.',status:502};
 return {message:prefix+'HTTP '+http+'. Check the key and project in Google AI Studio; the application has not verified provider access.',status:400};
}
export async function readGeminiJson(response:Response,maxBytes:number):Promise<unknown>{
 const reader=response.body?.getReader();if(!reader)throw Error('Missing response');
 const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(!value)continue;size+=value.length;if(size>maxBytes){await reader.cancel();throw Error('Response too large');}chunks.push(value);}}finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
