/** Map model-local integer labels to known registered IDs; reject malformed,
 * fabricated, duplicate and off-image coordinates. No automatic persistence. */
export type IllustrationMarker={componentId:string;x:number;y:number};
export function parseIllustrationMarkerSuggestions(text:string,children:ReadonlyArray<{id:string}>):IllustrationMarker[]{
 if(typeof text!=='string'||text.length>24000||children.length>60)throw Error('Invalid marker suggestion response');
 const raw=JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,''));
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==1||!Array.isArray(raw.markers)||raw.markers.length>children.length)throw Error('Invalid marker suggestion structure');
 const used=new Set<number>();
 return raw.markers.map((item:unknown)=>{
  if(!item||typeof item!=='object'||Array.isArray(item))throw Error('Invalid marker suggestion');
  const m=item as Record<string,unknown>;
  if(Object.keys(m).length!==3||typeof m.index!=='number'||!Number.isInteger(m.index)||m.index<1||m.index>children.length||used.has(m.index)||typeof m.x!=='number'||!Number.isFinite(m.x)||m.x<0||m.x>1||typeof m.y!=='number'||!Number.isFinite(m.y)||m.y<0||m.y>1)throw Error('Invalid marker suggestion coordinate or index');
  used.add(m.index);return {componentId:children[m.index-1].id,x:m.x,y:m.y};
 });
}
