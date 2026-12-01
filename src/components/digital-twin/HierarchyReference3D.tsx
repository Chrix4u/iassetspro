'use client';
import {useMemo,useState} from 'react';
import {Canvas} from '@react-three/fiber';
import {OrbitControls,Line,Html} from '@react-three/drei';
import {Button} from '@/components/ui/button';
import {buildHierarchyReference,type ReferenceNode} from './hierarchy-reference-layout';
export function HierarchyReference3D({components,selectedId,onSelect}:{components:ReferenceNode[];selectedId:string|null;onSelect:(id:string)=>void}){
 const [focus,setFocus]=useState<string|null>(null),[spacing,setSpacing]=useState(1),[show,setShow]=useState(false);
 const scene=useMemo(()=>buildHierarchyReference(components,focus),[components,focus]);
 const points=new Map(scene.nodes.map(n=>[n.id,n.position.map(x=>x*spacing) as [number,number,number]]));
 const distance=Math.max(8,scene.span*spacing);
 return <section className="min-w-0 space-y-3" data-testid="hierarchy-reference-3d">
  <div className="rounded-md border border-amber-500/40 p-3 text-xs"><strong>Interactive hierarchy reference — not physical CAD</strong><p className="mt-1 text-muted-foreground">The 3D blocks represent actual registered hierarchy records and their relationships. Shapes, sizes, spacing and separation are schematic; they do not represent dimensions, component locations or safe disassembly. Use authentic retained CAD for physical exploded geometry.</p></div>
  <div className="flex flex-wrap items-center gap-2">
   <Button type="button" size="sm" variant="outline" onClick={()=>setShow(v=>!v)}>{show?'Hide interactive 3D':'Open interactive 3D'}</Button>
   <Button type="button" size="sm" variant="outline" disabled={!selectedId} onClick={()=>setFocus(selectedId)}>Focus selected branch</Button>
   <Button type="button" size="sm" variant="outline" disabled={!focus} onClick={()=>setFocus(null)}>Entire machine</Button>
   <label className="flex items-center gap-2 text-xs">Separate blocks <input aria-label="Schematic block spacing" type="range" min="1" max="2.5" step="0.1" value={spacing} onChange={e=>setSpacing(Number(e.target.value))}/></label>
  </div>
  <p className="text-xs text-muted-foreground">{scene.nodes.length} hierarchy nodes shown{scene.unplaced?' · '+scene.unplaced+' cyclic, disconnected or over-limit nodes not laid out; inspect the hierarchy tree':''}. Select a block or item to open its component record.</p>
  {show&&scene.nodes.length>0&&<div className="h-[clamp(380px,60dvh,720px)] min-h-[380px] rounded-lg overflow-hidden bg-slate-950 border">
    <Canvas key={(focus||'all')+':'+scene.nodes.length} camera={{position:[distance*0.38,distance*0.35,distance],fov:48,near:0.1,far:Math.max(1000,distance*8)}} dpr={[1,1.5]} fallback={<div className="p-4 text-sm text-white">WebGL unavailable. Use the component list below.</div>}>
      <color attach="background" args={['#0f172a']}/><ambientLight intensity={0.8}/><directionalLight position={[5,8,8]} intensity={1.8}/>
      <OrbitControls makeDefault target={[0,-scene.maxDepth*0.7,0]} enableDamping/>
      {scene.nodes.map(n=>{const point=points.get(n.id)!,parent=n.parentId?points.get(n.parentId):null;return <group key={n.id}>
        {parent&&<Line points={[parent,point]} color="#64748b" lineWidth={1}/>}
        <mesh position={point} onClick={e=>{e.stopPropagation();onSelect(n.id);}}>
          <boxGeometry args={[1.05,0.65,0.65]}/><meshStandardMaterial color={n.id===selectedId?'#fbbf24':n.type==='assembly'||n.type==='subassembly'?'#0ea5e9':'#94a3b8'} metalness={0.12} roughness={0.75}/>
        </mesh>
        {n.id===selectedId&&<Html position={[point[0],point[1]+0.6,point[2]]} center><div className="max-w-44 rounded bg-slate-900/95 border border-slate-500 px-2 py-1 text-xs text-white whitespace-normal">{n.code} · {n.name}</div></Html>}
      </group>;})}
    </Canvas></div>}
  <div className="max-h-56 overflow-y-auto grid sm:grid-cols-2 gap-1">{scene.nodes.map(n=><button key={n.id} type="button" aria-pressed={selectedId===n.id} onClick={()=>onSelect(n.id)} className={'min-w-0 rounded border p-2 text-left text-xs break-words '+(selectedId===n.id?'border-primary bg-primary/10':'hover:bg-muted')}>{n.code} · {n.name}</button>)}</div>
 </section>;
}
