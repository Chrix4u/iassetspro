/** Minimal machine identity; no technical, financial, PM or hierarchy fields. */
export function parseRepairMachineInput(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Machine details required');
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).some(k=>!['name','assetTag','plantId','location'].includes(k)))throw new Error('Only basic machine identity fields are allowed');
 const value=(key:string,max:number,required=true)=>{
  const v=r[key];if(v===undefined&&!required)return '';
  if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f]/.test(v)||required&&!v.trim())throw new Error('Invalid '+key);
  return v.trim();
 };
 const name=value('name',160),assetTag=value('assetTag',64).toUpperCase(),plantId=value('plantId',128),location=value('location',200,false);
 if(!/^[A-Z0-9][A-Z0-9._/-]{0,63}$/.test(assetTag))throw new Error('Use a unique machine code with letters, numbers, dots, slashes or hyphens');
 return {name,assetTag,plantId,location:location||null};
}
