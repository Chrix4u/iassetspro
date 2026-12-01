/** A topology-only 3D layout, never a physical machine reconstruction. */
export type ReferenceNode={id:string;parentId?:string|null;name:string;componentCode:string;componentType:string};
export type ReferencePosition={id:string;parentId:string|null;name:string;code:string;type:string;position:[number,number,number]};
export function buildHierarchyReference(input:ReferenceNode[],focusId:string|null=null){
 const all=new Map(input.map(n=>[n.id,n])),children=new Map<string,ReferenceNode[]>();
 for(const item of all.values())if(item.parentId&&all.has(item.parentId)&&item.parentId!==item.id){const list=children.get(item.parentId)||[];list.push(item);children.set(item.parentId,list);}
 const ordered=(rows:ReferenceNode[])=>[...rows].sort((a,b)=>a.componentCode.localeCompare(b.componentCode,'en',{numeric:true})||a.id.localeCompare(b.id));
 const roots=focusId&&all.has(focusId)?[all.get(focusId)!]:ordered([...all.values()].filter(x=>!x.parentId||!all.has(x.parentId)));
 const nodes:ReferencePosition[]=[],seen=new Set<string>();let cursor=0,maxDepth=0;
 function visit(n:ReferenceNode,parentId:string|null,depth:number,group:number):number{
  if(seen.has(n.id)||depth>24||nodes.length>=400)return cursor;
  seen.add(n.id);maxDepth=Math.max(maxDepth,depth);
  const pos:ReferencePosition={id:n.id,parentId,name:n.name,code:n.componentCode,type:n.componentType,position:[0,-depth*1.45,group%2?0.65:-0.65]};
  nodes.push(pos);
  const xs=ordered(children.get(n.id)||[]).filter(c=>!seen.has(c.id)).map(c=>visit(c,n.id,depth+1,group));
  const x=xs.length?(xs[0]+xs[xs.length-1])/2:cursor++*1.35;
  pos.position[0]=x;return x;
 }
 roots.forEach((root,i)=>{visit(root,null,0,i);cursor+=1;});
 const center=nodes.length?(Math.min(...nodes.map(n=>n.position[0]))+Math.max(...nodes.map(n=>n.position[0])))/2:0;
 nodes.forEach(n=>{n.position[0]-=center;});
 return {nodes,span:Math.max(6,cursor*1.35,maxDepth*1.45),maxDepth,unplaced:focusId?0:all.size-nodes.length};
}

/** Paginate direct children for legible, bounded code overlays. All registered
 * branches remain reachable; no component is inferred or invented. */
export function directReferencePage(input:ReferenceNode[],focusId:string|null,page:number,pageSize=6){
 const subject=input.find(n=>n.id===focusId);
 const children=input.filter(n=>subject?n.parentId===subject.id:!n.parentId)
  .sort((a,b)=>a.componentCode.localeCompare(b.componentCode,'en',{numeric:true})||a.id.localeCompare(b.id));
 const pages=Math.max(1,Math.ceil(children.length/pageSize));
 const index=Math.min(Math.max(0,page),pages-1);
 const rows=children.slice(index*pageSize,index*pageSize+pageSize);
 const visible=subject?[{...subject,parentId:null},...rows]:rows;
 return {scene:buildHierarchyReference(visible,subject?.id||null),total:children.length,pages,index};
}
