import {z} from 'zod';
import {createHash} from 'node:crypto';
export type RegisteredNode={id:string;parentId:string|null;componentCode:string;name:string;componentType:string;lifecycleStatus:string};
export type ProposedNode={ref:string;parentRef:string;name:string;componentType:string;description:string};
const ref=z.string().regex(/^N[1-9][0-9]?$/);
const schema=z.object({nodes:z.array(z.object({
 ref,parentRef:z.string().regex(/^(ROOT|E[1-9][0-9]{0,2}|N[1-9][0-9]?)$/),
 name:z.string().trim().min(1).max(180),
 componentType:z.enum(['assembly','subassembly','component','part','instrument','auxiliary']),
 description:z.string().trim().max(600),
}).strict()).max(60)}).strict();
const normalized=(name:string)=>name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
export function hierarchyRevision(asset:{id:string;plantId:string|null;name:string;assetTag:string;isActive:boolean},rows:RegisteredNode[]){
 return createHash('sha256').update(JSON.stringify([asset,[...rows].sort((a,b)=>a.id.localeCompare(b.id))])).digest('hex');
}
export function existingReferences(rows:RegisteredNode[]){
 const ordered=[...rows].sort((a,b)=>a.id.localeCompare(b.id));
 const refs=new Map(ordered.map((r,i)=>[r.id,'E'+(i+1)]));
 return ordered.map(r=>({ref:refs.get(r.id)!,id:r.id,code:r.componentCode,name:r.name,componentType:r.componentType,parentRef:r.parentId?refs.get(r.parentId)||'INVALID':'ROOT'}));
}
/** Never let a model supply database IDs, codes or an operation other than add.
 * Require parents to precede children, reject same-parent duplicate names. */
export function parseHierarchyAdditions(text:string,existing:ReturnType<typeof existingReferences>):ProposedNode[]{
 if(typeof text!=='string'||text.length>96000)throw Error('Invalid proposal size');
 const raw=JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,''));
 const {nodes}=schema.parse(raw);
 const available=new Set(['ROOT',...existing.map(n=>n.ref)]);
 const names=new Set(existing.map(n=>n.parentRef+'\0'+normalized(n.name)));
 for(const node of nodes){
  const key=node.parentRef+'\0'+normalized(node.name);
  if(available.has(node.ref)||!available.has(node.parentRef)||names.has(key))throw Error('Proposal contains a duplicate or unresolved parent');
  available.add(node.ref);names.add(key);
 }
 return nodes;
}
export function reviewedAdditions(nodes:ProposedNode[],selection:unknown){
 if(!Array.isArray(selection)||!selection.length||selection.length>60||selection.some(x=>typeof x!=='string'))throw Error('Select at least one proposed node');
 const selected=new Set(selection as string[]),known=new Set(nodes.map(n=>n.ref));
 if(selected.size!==selection.length||[...selected].some(x=>!known.has(x)))throw Error('Unknown or duplicate selected node');
 const kept=nodes.filter(n=>selected.has(n.ref));
 if(kept.some(n=>n.parentRef.startsWith('N')&&!selected.has(n.parentRef)))throw Error('Select the proposed parent before its children');
 return kept;
}
export function refinementCode(previewId:string,ref:string){return 'AI-REF-'+previewId.toUpperCase()+'-'+ref;}
