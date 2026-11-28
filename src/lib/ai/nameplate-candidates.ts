/** An AI transcription is a candidate only, never an installed-machine identity. */
export const nameplateFields=['name','manufacturer','model','serialNumber','yearManufactured'] as const;
export type NameplateField=typeof nameplateFields[number];
export const nameplateLabels:Record<NameplateField,string>={name:'Suggested machine name',manufacturer:'Manufacturer',model:'Model',serialNumber:'Serial number',yearManufactured:'Year of manufacture'};
export type NameplateCandidate=Record<NameplateField,{value:string;observation:string}|null>;
export function normalizeNameplateCandidate(text:string):NameplateCandidate{
 if(text.length>32000)throw Error('Nameplate response is too large');
 let raw:unknown;
 try{raw=JSON.parse(text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}catch{throw Error('Provider did not return structured nameplate observations');}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid nameplate observations');
 const source=raw as Record<string,unknown>,result={} as NameplateCandidate;
 for(const field of nameplateFields){
  const entry=source[field];
  if(!entry||typeof entry!=='object'||Array.isArray(entry)){result[field]=null;continue;}
  const {value,observation,visible}=entry as Record<string,unknown>;
  if(visible!==true||typeof value!=='string'||typeof observation!=='string'){result[field]=null;continue;}
  const v=value.trim(),note=observation.trim();
  if(!v||v.length>140||!note||note.length>500||/[\u0000-\u001f\u007f]/.test(v)||/^(unknown|unreadable|not visible|n\/a|none|null|unspecified)$/i.test(v)){result[field]=null;continue;}
  if(field==='yearManufactured'&&(!/^\d{4}$/.test(v)||Number(v)<1800||Number(v)>new Date().getUTCFullYear())){result[field]=null;continue;}
  result[field]={value:v,observation:note};
 }
 return result;
}
