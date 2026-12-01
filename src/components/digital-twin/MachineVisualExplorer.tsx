'use client';

import { formatUiDate } from '@/lib/date-display';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { componentHealthEstimate } from '@/lib/assets/component-health-estimate';
import { supportsVisualMarkers, isIllustrativeVisual } from '@/lib/digital-twin/visual-marker-policy';
import { showConfirm } from '@/components/shared/AppDialogProvider';
import { useAuthStore } from '@/stores/authStore';
import { toast } from 'sonner';
import {
  Box, ChevronRight, Cpu, Focus, Image as ImageIcon, Layers3,
  Loader2, Maximize2, Minus, Network, Plus, RefreshCw, Sparkles,
  CalendarClock, PackageCheck, Target, Wrench, ZoomIn, ZoomOut,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SpecialistIllustrationControls } from './SpecialistIllustrationControls';
import {EngineeringSourceWorkspace} from '@/components/assets/EngineeringSourceWorkspace';
import {HierarchyReference3D} from './HierarchyReference3D';
import { DigitalTwinViewer } from './DigitalTwinViewer';
import { buildAnatomyReviewCsv, safeAnatomyExportFilename } from './anatomyReviewExport';
import { PrivateCadUploader, type PrivateCadModel } from './PrivateCadUploader';
import { SiteScanPanel } from './SiteScanPanel';
import { normalizeDigitalTwinScene } from '@/lib/digital-twin/normalize-scene';
import type { AssetMeshBinding } from './InteractiveMesh';
import type { ImportedAnatomyMesh } from './anatomyBindings';
import { suggestAnatomyMappings } from './anatomyMappingSuggestions';
import { wrapSchematicLabel } from '@/lib/machine-schematic-label';
import styles from './machine-visual-workspace.module.css';
import { MACHINE_PHOTO_VIEWPOINTS, machinePhotoViewLabel, type MachinePhotoViewpoint } from '@/lib/machine-photo-views';

type MachineComponent = {
  id: string;
  parentId?: string | null;
  componentCode: string;
  name: string;
  description?: string | null;
  componentType: string;
  criticality: string;
  lifecycleStatus: string;
  healthScore: number;
  operatingHours: number;
  specification?: string | null;
  _count?: { children?: number; sparePartLinks?: number; toolRequirements?: number; pmSchedules?: number };
};

type ComponentDetail = MachineComponent & {
  sparePartLinks?: Array<{
    id: string;
    sparePartCode: string;
    sparePartName: string;
    quantityRequired: number;
    inventoryItem?: {
      id: string;
      itemCode: string;
      name: string;
      currentStock: number;
      unitOfMeasure: string;
      unitCost?: number | null;
    } | null;
  }>;
  toolRequirements?: Array<{
    id: string;
    toolCode: string;
    toolName: string;
    quantityRequired: number;
    taskType: string;
    tool?: {
      id: string;
      name: string;
      toolCode: string;
      status: string;
      condition: string;
    } | null;
  }>;
  pmSchedules?: Array<{
    id: string;
    title: string;
    frequencyType: string;
    frequencyValue: number;
    nextDueDate?: string | null;
    priority: string;
    autoGenerateWO: boolean;
  }>;
  maintenanceHistory?: Array<{
    id: string;
    maintenanceType: string;
    description: string;
    startedAt?: string | null;
    completedAt?: string | null;
    durationMinutes?: number | null;
    cost?: number | null;
    workOrder?: { id: string; woNumber: string; title: string; status: string; type: string } | null;
    performedBy?: { id: string; fullName: string; username: string } | null;
  }>;
  workOrderComponents?: Array<{
    id: string;
    notes?: string | null;
    createdAt: string;
    workOrder: { id: string; woNumber: string; title: string; status: string; type: string; actualEnd?: string | null };
  }>;
};

type ComponentVisual = {
  id: string;
  assetId?: string | null;
  componentId?: string | null;
  visualType: string;
  title: string;
  imageUrl: string;
  hotspotData?: string | null;
  cameraData?: string | null;
  sourceProvider?: string | null;
  thumbnailUrl?: string | null;
  zoomLevel: number;
  isPrimary: boolean;
};

type AssetSummary = {
  id: string;
  name: string;
  assetTag: string;
  description?: string | null;
  imageUrl?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  criticality?: string | null;
  status?: string | null;
  specification?: string | null;
};

export type MachineExplorerSelection = {
  component: MachineComponent | null;
  path: MachineComponent[];
};

type MachineVisualExplorerProps = {
  asset: AssetSummary;
  initialComponentId?: string | null;
  onCommissionHierarchy?: () => void;
  selectionMode?: boolean;
  onSelectionChange?: (selection: MachineExplorerSelection) => void;
};

function safeJson(value?: string | null): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function badgeClass(criticality?: string) {
  if (criticality === 'critical') return 'border-red-200 bg-red-50 text-red-700';
  if (criticality === 'high') return 'border-amber-200 bg-amber-50 text-amber-700';
  return 'border-slate-200 bg-slate-50 text-slate-700';
}

function HierarchyNode({
  node, childrenByParent, selectedId, onSelect, expandedIds, onToggle, depth = 0,
}: {
  node: MachineComponent;
  childrenByParent: Map<string, MachineComponent[]>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
  depth?: number;
}) {
  const children = childrenByParent.get(node.id) || [];
  const expanded = expandedIds.has(node.id);
  const nodeIcon = node.componentType === 'assembly'
    ? <Layers3 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
    : node.componentType === 'subassembly'
      ? <Network className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      : node.componentType === 'part'
        ? <Wrench className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        : <Cpu className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />;
  return (
    <div>
      <div
        className={
          'flex w-full items-center rounded-lg border px-2.5 py-2 transition-colors hover:bg-muted/60 '
          + (selectedId === node.id ? 'border-primary bg-primary/5' : 'border-transparent')
        }
        style={{ paddingLeft: 10 + depth * 14 }}
      >
        {children.length > 0 ? (
          <button
            type="button"
            aria-label={(expanded ? 'Collapse ' : 'Expand ') + node.name}
            aria-expanded={expanded}
            onClick={() => onToggle(node.id)}
            className="mr-1 rounded p-0.5 hover:bg-muted cursor-pointer"
          >
            <ChevronRight className={'h-3.5 w-3.5 text-muted-foreground transition-transform ' + (expanded ? 'rotate-90' : '')} />
          </button>
        ) : <span className="mr-1 h-4 w-4 shrink-0" />}
        <button type="button" onClick={() => onSelect(node.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer">
          {nodeIcon}
          <span className="min-w-0 flex-1">
            <span className="block whitespace-normal break-words text-xs font-medium leading-snug">{node.name}</span>
            <span className="block whitespace-normal break-all text-[10px] text-muted-foreground">{node.componentCode} · {node.componentType}</span>
          </span>
        </button>
      </div>
      {expanded && children.map((child) => (
        <HierarchyNode
          key={child.id}
          node={child}
          childrenByParent={childrenByParent}
          selectedId={selectedId}
          onSelect={onSelect}
          expandedIds={expandedIds}
          onToggle={onToggle}
          depth={depth + 1}
        />
      ))}
    </div>
  );
}


function EngineeringSchematic({
  asset, components, selectedId, onSelect, zoom, pan, panHandlers,
}: {
  asset: AssetSummary;
  components: MachineComponent[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  zoom: number;
  pan: { x: number; y: number };
  panHandlers: {
    onPointerDown: React.PointerEventHandler<HTMLDivElement>;
    onPointerMove: React.PointerEventHandler<HTMLDivElement>;
    onPointerUp: React.PointerEventHandler<HTMLDivElement>;
    onPointerCancel: React.PointerEventHandler<HTMLDivElement>;
    onWheel: React.WheelEventHandler<HTMLDivElement>;
  };
}) {
  // Each view shows the selected record and its direct children. Every sibling
  // is reachable through bounded pages instead of an unreadable full-tree image.
  const [page,setPage]=useState(0);
  const subject=components.find(c=>c.id===selectedId);
  const children=components.filter(c=>subject?c.parentId===subject.id:!c.parentId);
  const pageCount=Math.max(1,Math.ceil(children.length/6));
  const currentPage=Math.min(page,pageCount-1);
  const visible=children.slice(currentPage*6,currentPage*6+6);
  const layout=Array.from({length:Math.ceil(visible.length/2)},(_,i)=>visible.slice(i*2,i*2+2));
  const rootNameLines = wrapSchematicLabel(subject?.name||asset.name, 28);
  const rootCodeLines = wrapSchematicLabel(subject?.componentCode||asset.assetTag, 36);
  const rootHeight = Math.max(90, 22 + rootNameLines.length * 18 + rootCodeLines.length * 14 + 15);
  const rootTop = 24;
  const rootBottom = rootTop + rootHeight;
  const rootWidth = 290;
  const width = 640;
  const positions = new Map<string, { x: number; top: number; height: number; names: string[]; codes: string[] }>();
  let rowTop = rootBottom + 54;
  layout.forEach((row) => {
    const gap = width / (row.length + 1);
    let maxRowHeight = 0;
    row.forEach((component, index) => {
      const names = wrapSchematicLabel(component.name, 27);
      const codes = wrapSchematicLabel(component.componentCode + ' · ' + component.componentType, 34);
      const nodeHeight = Math.max(80, 17 + names.length * 16 + codes.length * 13 + 16);
      positions.set(component.id, { x: gap * (index + 1), top: rowTop, height: nodeHeight, names, codes });
      maxRowHeight = Math.max(maxRowHeight, nodeHeight);
    });
    rowTop += maxRowHeight + 54;
  });
  const height = Math.max(430, rowTop + 14);

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs" data-testid="diagram-branch-navigation"><span className="text-muted-foreground">{children.length} direct {children.length===1?'child':'children'} · hierarchy schematic, not physical geometry</span>{pageCount>1&&<div className="flex items-center gap-1"><Button type="button" size="sm" variant="outline" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>Previous</Button><span>{currentPage+1} / {pageCount}</span><Button type="button" size="sm" variant="outline" disabled={currentPage+1>=pageCount} onClick={()=>setPage(currentPage+1)}>Next</Button></div>}</div>
      <div
      data-testid="machine-diagram-viewport"
      className={styles.canvas+" relative w-full min-w-0 max-w-full overflow-hidden rounded-xl border bg-slate-950 cursor-grab active:cursor-grabbing touch-none"}
      {...panHandlers}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Machine component engineering schematic"
        className="block h-full w-full min-w-0 max-w-full select-none transition-transform duration-75"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: 'center center' }}
      >
        <defs>
          <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(148,163,184,0.09)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={width} height={height} fill="#020617" />
        <rect width={width} height={height} fill="url(#grid)" />
        <g onClick={() => onSelect(subject?.parentId||null)} onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(subject?.parentId||null); }
        }} role="button" tabIndex={0} aria-label={subject?'Up one level from '+subject.name:`Select machine ${asset.name}`} className="cursor-pointer">
          <title>{subject?.name||asset.name} · {subject?.componentCode||asset.assetTag}</title>
          <rect x={width / 2 - rootWidth / 2} y={rootTop} rx={14} width={rootWidth} height={rootHeight}
            fill="#0f766e" stroke="#38bdf8" strokeWidth="2" />
          {rootNameLines.map((line, index) => (
            <text key={'root-name-' + index} x={width / 2} y={rootTop + 26 + index * 18}
              textAnchor="middle" fill="#f8fafc" fontSize="14" fontWeight="700">{line}</text>
          ))}
          {rootCodeLines.map((line, index) => (
            <text key={'root-code-' + index} x={width / 2} y={rootTop + 32 + rootNameLines.length * 18 + index * 14}
              textAnchor="middle" fill="#94a3b8" fontSize="11">{line}</text>
          ))}
        </g>
        {layout.flat().map((component) => {
          const pos = positions.get(component.id);
          if (!pos) return null;
          const parent = component.parentId ? positions.get(component.parentId) : null;
          const parentX = parent?.x ?? width / 2;
          const parentBottom = parent ? parent.top + parent.height : rootBottom;
          return (
            <line key={'edge-' + component.id} x1={parentX} y1={parentBottom}
              x2={pos.x} y2={pos.top} stroke="#475569" strokeWidth="2" />
          );
        })}
        {layout.flat().map((component) => {
          const pos = positions.get(component.id);
          if (!pos) return null;
          const selected = selectedId === component.id;
          return (
            <g key={component.id} role="button" tabIndex={0}
              aria-label={`Select ${component.name}`}
              onClick={() => onSelect(component.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(component.id); }
              }} className="cursor-pointer">
              <title>{component.name} · {component.componentCode} · {component.componentType}</title>
              <rect x={pos.x - 106} y={pos.top} rx={10} width={212} height={pos.height}
                fill={selected ? '#0f766e' : '#0f172a'}
                stroke={selected ? '#5eead4' : '#64748b'} strokeWidth={selected ? 3 : 1.5} />
              {pos.names.map((line, index) => (
                <text key={'name-' + index} x={pos.x} y={pos.top + 22 + index * 16}
                  textAnchor="middle" fill="#f8fafc" fontSize="12" fontWeight="600">{line}</text>
              ))}
              {pos.codes.map((line, index) => (
                <text key={'code-' + index} x={pos.x} y={pos.top + 28 + pos.names.length * 16 + index * 13}
                  textAnchor="middle" fill="#94a3b8" fontSize="10">{line}</text>
              ))}
            </g>
          );
        })}
      </svg>
      </div>
    </div>
  );
}


function ProgrammaticEngineeringView({
  asset, selected, childNodes, exploded, zoom, pan, onSelect,
}: {
  asset: AssetSummary;
  selected: MachineComponent | null;
  childNodes: MachineComponent[];
  exploded: boolean;
  zoom: number;
  pan: { x: number; y: number };
  onSelect: (id: string) => void;
}) {
  const subjectName = selected?.name || asset.name;
  const subjectCode = selected?.componentCode || asset.assetTag;
  const subjectType = selected?.componentType || 'machine';
  const visibleChildren = childNodes.slice(0, 10);
  const width = 1040;
  const height = 620;
  const centerX = width / 2;
  const centerY = exploded ? 250 : 270;
  const bodyWidth = selected?.componentType === 'part' ? 300 : 430;
  const bodyHeight = selected?.componentType === 'part' ? 150 : 220;

  return (
    <div className="relative min-h-[330px] overflow-hidden rounded-xl border bg-slate-950 sm:min-h-[500px]">
      <div
        className="origin-center select-none transition-transform duration-75"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: 'center center' }}
      >
        <svg
          viewBox={'0 0 ' + width + ' ' + height}
          className="mx-auto h-[330px] w-full min-w-0 sm:h-auto sm:min-h-[500px]"
          role="img"
          aria-label={(exploded ? 'Exploded engineering view of ' : '2D engineering view of ') + subjectName}
        >
          <defs>
            <pattern id={exploded ? 'exploded-grid' : 'technical-grid'} width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(148,163,184,0.08)" strokeWidth="1" />
            </pattern>
            <marker id="engineering-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,0 L8,4 L0,8 z" fill="#64748b" />
            </marker>
          </defs>
          <rect width={width} height={height} fill="#020617" />
          <rect width={width} height={height} fill={'url(#' + (exploded ? 'exploded-grid' : 'technical-grid') + ')'} />

          <text x="42" y="42" fill="#e2e8f0" fontSize="20" fontWeight="700">{subjectName}</text>
          <text x="42" y="66" fill="#94a3b8" fontSize="12">{subjectCode} · {subjectType} · deterministic engineering fallback</text>

          <g>
            <line x1={centerX - bodyWidth / 2 - 60} y1={centerY} x2={centerX + bodyWidth / 2 + 60} y2={centerY} stroke="#334155" strokeDasharray="8 8" />
            <line x1={centerX} y1={centerY - bodyHeight / 2 - 60} x2={centerX} y2={centerY + bodyHeight / 2 + 60} stroke="#334155" strokeDasharray="8 8" />
            <rect
              x={centerX - bodyWidth / 2}
              y={centerY - bodyHeight / 2}
              width={bodyWidth}
              height={bodyHeight}
              rx="16"
              fill="#0f172a"
              stroke="#38bdf8"
              strokeWidth="3"
            />
            <rect
              x={centerX - bodyWidth / 2 + 28}
              y={centerY - bodyHeight / 2 + 28}
              width={bodyWidth - 56}
              height={bodyHeight - 56}
              rx="10"
              fill="none"
              stroke="#64748b"
              strokeWidth="2"
              strokeDasharray={exploded ? '12 8' : undefined}
            />
            <circle cx={centerX} cy={centerY} r={selected?.componentType === 'part' ? 38 : 54} fill="#0b2536" stroke="#5eead4" strokeWidth="3" />
            <circle cx={centerX} cy={centerY} r={selected?.componentType === 'part' ? 16 : 24} fill="#020617" stroke="#94a3b8" strokeWidth="2" />
            <text x={centerX} y={centerY + bodyHeight / 2 + 34} textAnchor="middle" fill="#cbd5e1" fontSize="12">{subjectCode}</text>
          </g>

          {visibleChildren.map((child, index) => {
            const count = Math.max(visibleChildren.length, 1);
            const lane = index - (count - 1) / 2;
            const childX = exploded ? centerX + lane * 120 : (index % 2 === 0 ? 170 : width - 170);
            const childY = exploded ? 470 : 145 + Math.floor(index / 2) * 86;
            const startX = exploded ? centerX : (childX < centerX ? centerX - bodyWidth / 2 : centerX + bodyWidth / 2);
            const startY = exploded ? centerY + bodyHeight / 2 : centerY;
            return (
              <g key={child.id} onClick={() => onSelect(child.id)} className="cursor-pointer">
                <line
                  x1={startX}
                  y1={startY}
                  x2={childX}
                  y2={childY - 30}
                  stroke="#64748b"
                  strokeWidth="1.5"
                  markerEnd="url(#engineering-arrow)"
                />
                <rect x={childX - 82} y={childY - 30} width="164" height="60" rx="9" fill="#111827" stroke="#64748b" />
                <text x={childX} y={childY - 4} textAnchor="middle" fill="#f8fafc" fontSize="10" fontWeight="600">
                  {child.name.length > 24 ? child.name.slice(0, 22) + '…' : child.name}
                </text>
                <text x={childX} y={childY + 15} textAnchor="middle" fill="#94a3b8" fontSize="8.5">{child.componentCode}</text>
              </g>
            );
          })}

          {visibleChildren.length === 0 && (
            <text x={centerX} y="548" textAnchor="middle" fill="#94a3b8" fontSize="12">
              Lowest registered maintainable level · no child geometry registered
            </text>
          )}
          <text x="42" y="588" fill="#64748b" fontSize="10">
            Programmatic 2D engineering fallback — AI imagery remains separate and requires a configured image provider.
          </text>
        </svg>
      </div>
    </div>
  );
}


async function loadAllMachineComponents(assetId: string): Promise<MachineComponent[]> {
  const all: MachineComponent[] = [];
  let page = 1;
  let totalPages = 1;

  do {
    const response = await api.get(
      '/api/component-registry?assetId=' + encodeURIComponent(assetId)
      + '&limit=100&page=' + page,
    );
    if (!response.success) {
      throw new Error(response.error || 'Failed to load machine component hierarchy');
    }

    all.push(...((response.data || []) as MachineComponent[]));
    const reportedTotalPages = Number(response.pagination?.totalPages || 1);
    totalPages = Number.isFinite(reportedTotalPages) && reportedTotalPages > 0
      ? Math.min(reportedTotalPages, 1000)
      : 1;
    page += 1;
  } while (page <= totalPages);

  return all;
}

export function MachineVisualExplorer({
  asset,
  initialComponentId = null,
  onCommissionHierarchy,
  selectionMode = false,
  onSelectionChange,
}: MachineVisualExplorerProps) {
  const {hasPermission,isAdmin}=useAuthStore();
  const canManagePhotos=isAdmin()||hasPermission('digital_twin.manage')||hasPermission('assets.hierarchy');
  const [components, setComponents] = useState<MachineComponent[]>([]);
  const [visuals, setVisuals] = useState<ComponentVisual[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialComponentId);
  const [selectedDetail, setSelectedDetail] = useState<ComponentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState('diagram');
  const [compactPanel,setCompactPanel]=useState<'canvas'|'hierarchy'|'details'> ('canvas');
  const [wideCanvas,setWideCanvas]=useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number; dragging: boolean } | null>(null);
  const touchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    distance: number;
    zoom: number;
    pan: { x: number; y: number };
    midpoint: { x: number; y: number };
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [photoTitle,setPhotoTitle]=useState('');
  const [photoUrl,setPhotoUrl]=useState('');
  const [photoFile,setPhotoFile]=useState<File|null>(null);
  const [photoViewpoint,setPhotoViewpoint]=useState<MachinePhotoViewpoint>('front');
  const [selectedPhotoId,setSelectedPhotoId]=useState<string|null>(null);
  const [selectedDrawingId,setSelectedDrawingId]=useState<string|null>(null);
  const [drawingFile,setDrawingFile]=useState<File|null>(null);
  const [drawingReference,setDrawingReference]=useState('');
  const [privatePhoto,setPrivatePhoto]=useState<{id:string;url:string}|null>(null);
  const [photoSaving,setPhotoSaving]=useState(false);
  const [markerEditing,setMarkerEditing]=useState(false);
  const [markerVisualId,setMarkerVisualId]=useState<string|null>(null);
  const [markerRevision,setMarkerRevision]=useState<string|null>(null);
  const [suggestingMarkers,setSuggestingMarkers]=useState(false);
  const [suggestionNote,setSuggestionNote]=useState('');
  const markerContext=useRef<{id:string|null;revision:string|null}>({id:null,revision:null});
  const [markerTarget,setMarkerTarget]=useState('');
  const [markersSaving,setMarkersSaving]=useState(false);
  const [photoMarkers,setPhotoMarkers]=useState<Array<{componentId:string;x:number;y:number}>>([]);
  const [tourActive,setTourActive]=useState(false);

  const [twinId, setTwinId] = useState<string | null>(null);
  const [twinName, setTwinName] = useState<string | null>(null);
  const [twinLoading, setTwinLoading] = useState(true);
  const canLinkAnatomy = isAdmin() || hasPermission('digital_twin.manage');
  const canViewPrivateCadTrace = isAdmin() || hasPermission('digital_twin.view') ||
    hasPermission('digital_twin.manage');
  const [inspectedAnatomy, setInspectedAnatomy] = useState<(ImportedAnatomyMesh & {modelId?: string}) | null>(null);
  const [importedAnatomy, setImportedAnatomy] = useState<ImportedAnatomyMesh[]>([]);
  const [importedAnatomyModelId, setImportedAnatomyModelId] = useState<string | undefined>();
  const [showMappingSuggestions, setShowMappingSuggestions] = useState(false);
  const onAnatomyMeshList = useCallback((next: ImportedAnatomyMesh[], modelId?: string) => {
    setImportedAnatomy(previous => previous.length===next.length &&
      previous.every((item,index)=>item.id===next[index].id &&
        item.componentId===next[index].componentId && item.path===next[index].path)
      ? previous : next);
    setImportedAnatomyModelId(modelId);
  }, []);
  const [anatomyTargetId, setAnatomyTargetId] = useState('');
  const [anatomyMappingSaving, setAnatomyMappingSaving] = useState(false);
  const [anatomyRevision, setAnatomyRevision] = useState(0);
  const [demoModel, setDemoModel] = useState<'pump' | 'gearbox' | null>(null);
  const [privateCadModel, setPrivateCadModel] = useState<PrivateCadModel | null>(null);
  const [privateBindings, setPrivateBindings] = useState<AssetMeshBinding[]>([]);
  const [publishingCadScene, setPublishingCadScene] = useState(false);
  const [exportingCadMaintenanceTrace, setExportingCadMaintenanceTrace] = useState(false);
  const [twinRevision, setTwinRevision] = useState(0);
  useEffect(() => {
    if (!privateCadModel?.id) {
      setPrivateBindings([]);
      return;
    }
    let cancelled = false;
    void api.get<Array<Record<string, unknown>>>('/api/mesh-bindings?modelId=' +
      encodeURIComponent(privateCadModel.id) + '&assetId=' + encodeURIComponent(asset.id))
      .then(response => {
        if (cancelled) return;
        if (!response.success) throw new Error(response.error || 'Failed to load private CAD mappings');
        const scene = normalizeDigitalTwinScene({
          id: 'private-' + privateCadModel.id, assetId: asset.id,
          model: { meshBindings: response.data || [] },
        });
        setPrivateBindings(scene.meshBindings || []);
      })
      .catch(() => { if(!cancelled) setPrivateBindings([]); });
    return () => { cancelled = true; };
  }, [privateCadModel?.id, anatomyRevision, asset.id]);
  const onAnatomySelection = useCallback((mesh: (ImportedAnatomyMesh & {modelId?:string}) | null) => {
    setInspectedAnatomy(previous => {
      if(previous?.id === mesh?.id && previous?.componentId === mesh?.componentId &&
         previous?.modelId === mesh?.modelId) return previous;
      return mesh;
    });
    setAnatomyTargetId(mesh?.componentId || '');
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [allComponents, visualRes] = await Promise.all([
        loadAllMachineComponents(asset.id),
        api.get('/api/component-visuals?assetId=' + encodeURIComponent(asset.id)),
      ]);
      setComponents(allComponents);
      if (visualRes.success) setVisuals((visualRes.data || []) as ComponentVisual[]);
    } catch {
      toast.error('Failed to load machine visual data');
    } finally {
      setLoading(false);
    }
  }, [asset.id]);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => { setSelectedId(initialComponentId); }, [asset.id, initialComponentId]);
  useEffect(() => {
    setInspectedAnatomy(null);
    setAnatomyTargetId('');
    setDemoModel(null);
    setPrivateCadModel(null);
    setImportedAnatomy([]);
    setImportedAnatomyModelId(undefined);
    setShowMappingSuggestions(false);
  }, [asset.id]);

  useEffect(() => {
    let cancelled = false;
    setTwinLoading(true);
    setTwinId(null);
    setTwinName(null);
    api.get<Array<{ id: string; name: string }>>('/api/digital-twins?assetId=' + encodeURIComponent(asset.id) + '&limit=1')
      .then((response) => {
        if (cancelled || !response.success) return;
        const twin = response.data?.[0];
        if (twin) {
          setTwinId(twin.id);
          setTwinName(twin.name);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTwinId(null);
          setTwinName(null);
        }
      })
      .finally(() => { if (!cancelled) setTwinLoading(false); });
    return () => { cancelled = true; };
  }, [asset.id]);
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [selectedId, mode]);

  const resetViewport = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const panHandlers = useMemo(() => ({
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if ((event.target as Element).closest('button, a, input, textarea, select')) return;
      touchPointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchPointersRef.current.size >= 2) {
        const [first, second] = [...touchPointersRef.current.values()];
        pinchRef.current = {
          distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
          zoom,
          pan: { ...pan },
          midpoint: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
        };
        dragRef.current = null;
      } else {
        dragRef.current = {
          pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
          originX: pan.x, originY: pan.y, dragging: false,
        };
      }
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!touchPointersRef.current.has(event.pointerId)) return;
      touchPointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchPointersRef.current.size >= 2 && pinchRef.current) {
        const [first, second] = [...touchPointersRef.current.values()];
        const midpoint = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
        const distance = Math.max(1, Math.hypot(first.x - second.x, first.y - second.y));
        const gesture = pinchRef.current;
        const nextZoom = Math.min(4, Math.max(0.5, gesture.zoom * distance / gesture.distance));
        const ratio = nextZoom / gesture.zoom;
        const bounds = event.currentTarget.getBoundingClientRect();
        setZoom(nextZoom);
        setPan({
          x: gesture.pan.x + midpoint.x - gesture.midpoint.x
            + (1 - ratio) * (gesture.midpoint.x - bounds.left - bounds.width / 2 - gesture.pan.x),
          y: gesture.pan.y + midpoint.y - gesture.midpoint.y
            + (1 - ratio) * (gesture.midpoint.y - bounds.top - bounds.height / 2 - gesture.pan.y),
        });
        return;
      }
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const deltaX = event.clientX - drag.startX;
      const deltaY = event.clientY - drag.startY;
      if (!drag.dragging) {
        if (Math.hypot(deltaX, deltaY) < 5) return;
        drag.dragging = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      setPan({ x: drag.originX + deltaX, y: drag.originY + deltaY });
    },
    onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
      touchPointersRef.current.delete(event.pointerId);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      if (touchPointersRef.current.size < 2) {
        pinchRef.current = null;
        const remaining = [...touchPointersRef.current.entries()][0];
        dragRef.current = remaining
          ? { pointerId: remaining[0], startX: remaining[1].x, startY: remaining[1].y,
              originX: pan.x, originY: pan.y, dragging: false }
          : null;
      }
    },
    onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => {
      touchPointersRef.current.delete(event.pointerId);
      pinchRef.current = null;
      dragRef.current = null;
    },
    // Ctrl/trackpad pinch works without stealing ordinary wheel-based page scrolling.
    onWheel: (event: React.WheelEvent<HTMLDivElement>) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      setZoom((current) => Math.max(0.5, Math.min(4, +(current * (event.deltaY > 0 ? 0.9 : 1.1)).toFixed(2))));
    },
  }), [pan.x, pan.y, zoom]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedId) {
      setSelectedDetail(null);
      setDetailLoading(false);
      return;
    }

    setDetailLoading(true);
    api.get('/api/component-registry/' + encodeURIComponent(selectedId))
      .then((response) => {
        if (cancelled) return;
        if (response.success) setSelectedDetail((response.data || null) as ComponentDetail | null);
        else setSelectedDetail(null);
      })
      .catch(() => {
        if (!cancelled) setSelectedDetail(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => { cancelled = true; };
  }, [selectedId]);

  const componentMap = useMemo(() => new Map(components.map((item) => [item.id, item])), [components]);
  const anatomyCoverage = useMemo(
    () => suggestAnatomyMappings(importedAnatomy, components), [importedAnatomy, components]);

  const exportAnatomyReview = useCallback(() => {
    if (!canLinkAnatomy || !importedAnatomyModelId || !importedAnatomy.length) return;
    const date = new Intl.DateTimeFormat('en-GB', {
      day:'2-digit',month:'2-digit',year:'numeric',
    }).format(new Date()).replaceAll('/', '-');
    const contents = buildAnatomyReviewCsv({
      assetTag: asset.assetTag,
      modelId: importedAnatomyModelId,
      reportDate: date,
      meshes: importedAnatomy,
      candidates: anatomyCoverage.candidates,
      components,
    });
    const blobUrl = URL.createObjectURL(new Blob([contents], {
      type: 'text/csv;charset=utf-8',
    }));
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = safeAnatomyExportFilename(asset.assetTag, date);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1200);
    toast.success('Source-backed CAD mapping review exported. Proposed identities still require engineer approval.');
  }, [asset.assetTag, importedAnatomyModelId, importedAnatomy, components, anatomyCoverage, canLinkAnatomy]);
  const exportCadMaintenanceTrace = useCallback(async () => {
    if (!privateCadModel?.id || !canViewPrivateCadTrace || exportingCadMaintenanceTrace) return;
    setExportingCadMaintenanceTrace(true);
    try {
      const result=await api.get<unknown>(
        '/api/smart-anatomy/models/' + encodeURIComponent(privateCadModel.id) + '/maintenance-trace',
      );
      if (!result.success || !result.data) {
        toast.error(result.error || 'Unable to verify the CAD maintenance trace');
        return;
      }
      const date = new Intl.DateTimeFormat('en-GB', {
        day:'2-digit',month:'2-digit',year:'numeric',
      }).format(new Date()).replaceAll('/', '-');
      const fileName = safeAnatomyExportFilename(asset.assetTag, date)
        .replace('CAD-Review-', 'CAD-Maintenance-Trace-').replace(/\.csv$/i,'.json');
      const body = JSON.stringify(result.data,null,2) + '\n';
      const url = URL.createObjectURL(new Blob([body],{
        type:'application/json;charset=utf-8',
      }));
      const anchor = document.createElement('a');
      anchor.href=url;
      anchor.download=fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),1200);
      toast.success('Source-verified CAD links and existing PM, work order, spare and tool references exported.');
    } catch {
      toast.error('Unable to export source-verified CAD maintenance trace');
    } finally {
      setExportingCadMaintenanceTrace(false);
    }
  }, [privateCadModel,canViewPrivateCadTrace,exportingCadMaintenanceTrace,asset.assetTag]);

  const handle3DComponentSelect = useCallback((componentId: string, meshName: string) => {
    if (!componentMap.has(componentId)) {
      toast.error(`3D mesh ${meshName} is not mapped to a registered component on this machine`);
      return;
    }
    setSelectedId(componentId);
  }, [componentMap]);
  const mapInspectedAnatomy = useCallback(async () => {
    const mesh=inspectedAnatomy;
    if(!canLinkAnatomy || !mesh?.modelId || !anatomyTargetId ||
      !components.some(component=>component.id===anatomyTargetId)) return;
    if (privateCadModel?.id === mesh.modelId && privateCadModel.isActive) {
      toast.error('Approved CAD links are frozen. Import a new revision to change component mappings.');
      return;
    }
    setAnatomyMappingSaving(true);
    try {
      const query=new URLSearchParams({modelId:mesh.modelId,assetId:asset.id});
      const existingResponse=await api.get<Array<{id:string;meshName:string;meshPath?:string|null}>>(
        '/api/mesh-bindings?'+query);
      if(!existingResponse.success) throw new Error(existingResponse.error || 'Cannot verify existing part mappings');
      const existing=(existingResponse.data||[]).find(binding=>
        binding.meshPath===mesh.path || binding.meshName===mesh.path);
      // Canonical source-path identifier supports duplicate OEM mesh names
      // with the existing unique(modelId,meshName) schema.
      const payload={assetId:asset.id,componentId:anatomyTargetId,meshType:'component',
        meshName:mesh.path,meshPath:mesh.path,isClickable:true};
      const result=existing
        ? await api.put('/api/mesh-bindings/'+encodeURIComponent(existing.id),payload)
        : await api.post('/api/mesh-bindings',{modelId:mesh.modelId,...payload});
      if(!result.success) throw new Error(result.error || 'Could not link geometry to component');
      toast.success('CAD node linked to the existing registered machine component');
      setAnatomyRevision(value=>value+1);
    }catch(error){toast.error(error instanceof Error?error.message:'Could not save component link');}
    finally{setAnatomyMappingSaving(false);}
  }, [inspectedAnatomy,canLinkAnatomy,anatomyTargetId,components,asset.id,privateCadModel]);

  const publishReviewedCadScene = useCallback(async () => {
    const selectedModel = privateCadModel;
    if (!canLinkAnatomy || !selectedModel?.isActive || !selectedModel.id || publishingCadScene) return;
    setPublishingCadScene(true);
    try {
      let effectiveTwinId = twinId;
      let effectiveTwinName = twinName;
      if (!effectiveTwinId) {
        const createdTwin = await api.post<{id:string;name:string}>('/api/digital-twins', {
          assetId:asset.id, name:asset.name+' Digital Twin', type:'other',
          description:'Asset digital twin with reviewed Smart Anatomy CAD',
        });
        if (createdTwin.success && createdTwin.data?.id) {
          effectiveTwinId=createdTwin.data.id;
          effectiveTwinName=createdTwin.data.name;
        } else {
          // Another authorized engineer may have commissioned the same asset.
          const existing = await api.get<Array<{id:string;name:string}>>(
            '/api/digital-twins?assetId='+encodeURIComponent(asset.id)+'&limit=1');
          effectiveTwinId=existing.success ? existing.data?.[0]?.id || null : null;
          effectiveTwinName=existing.success ? existing.data?.[0]?.name || null : null;
        }
      }
      if (!effectiveTwinId) throw new Error('Unable to resolve the Digital Twin for this machine');
      const scene = await api.post<{id:string}>('/api/digital-twin-scenes', {
        twinId:effectiveTwinId,
        modelId:selectedModel.id,
        name:selectedModel.name+' · Engineer-reviewed CAD',
        description:'Private, source-reviewed model for 3D technical inspection only',
        sceneType:'3d', environment:'industrial',
      });
      if (!scene.success || !scene.data?.id) throw new Error(scene.error || 'Could not publish approved CAD scene');
      setTwinId(effectiveTwinId);
      setTwinName(effectiveTwinName);
      setTwinRevision(revision=>revision+1);
      setPrivateCadModel(null);
      setInspectedAnatomy(null);
      setDemoModel(null);
      toast.success('Reviewed CAD is now available in this asset’s Digital Twin. Physical maintenance instructions remain separately controlled.');
    } catch(error) {
      toast.error(error instanceof Error?error.message:'Unable to commission the Digital Twin scene');
    } finally { setPublishingCadScene(false); }
  },[privateCadModel,canLinkAnatomy,publishingCadScene,twinId,twinName,asset.id,asset.name]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, MachineComponent[]>();
    components.forEach((item) => {
      if (item.parentId) map.set(item.parentId, [...(map.get(item.parentId) || []), item]);
    });
    return map;
  }, [components]);
  const roots = useMemo(() => components.filter((item) => !item.parentId), [components]);
  const selected = selectedId ? componentMap.get(selectedId) || null : null;
  const detail = selectedDetail && selectedDetail.id === selectedId ? selectedDetail : null;

  useEffect(() => {
    if (!selectedId) return;
    setExpandedIds((current) => {
      const next = new Set(current);
      let node = componentMap.get(selectedId);
      let guard = 0;
      while (node?.parentId && guard < 12) {
        next.add(node.parentId);
        node = componentMap.get(node.parentId);
        guard += 1;
      }
      return next;
    });
  }, [selectedId, componentMap]);

  const toggleExpanded = useCallback((id: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const path = useMemo(() => {
    if (!selected) return [];
    const chain: MachineComponent[] = [];
    let current: MachineComponent | undefined = selected;
    let guard = 0;
    while (current && guard < 12) {
      chain.unshift(current);
      current = current.parentId ? componentMap.get(current.parentId) : undefined;
      guard += 1;
    }
    return chain;
  }, [selected, componentMap]);

  useEffect(() => {
    if (loading) return;
    onSelectionChange?.({ component: selected, path });
  }, [loading, onSelectionChange, selected, path]);

  const tourOrder=useMemo(()=>{
    const result:MachineComponent[]=[],visited=new Set<string>();
    const walk=(node:MachineComponent)=>{
      if(visited.has(node.id))return;
      visited.add(node.id);result.push(node);
      (childrenByParent.get(node.id)||[]).forEach(walk);
    };
    roots.forEach(walk);
    return result;
  },[roots,childrenByParent]);
  useEffect(()=>{
    if(!tourActive||tourOrder.length===0)return;
    const tick=window.setInterval(()=>setSelectedId(current=>{
      const index=tourOrder.findIndex(item=>item.id===current);
      if(index>=tourOrder.length-1){setTourActive(false);return current;}
      return tourOrder[index+1].id;
    }),2800);
    return ()=>window.clearInterval(tick);
  },[tourActive,tourOrder]);
  const nextTourPart=()=>setSelectedId(current=>{
    const index=tourOrder.findIndex(item=>item.id===current);
    return tourOrder[(index+1)%tourOrder.length]?.id||null;
  });
  const desiredType = mode === 'photo' ? 'photo' : mode === 'realistic'
    ? 'ai_realistic'
    : mode === 'exploded'
      ? 'exploded'
      : 'technical_2d';
  const photoOptions=useMemo(()=>{
    const selectedPhotos=visuals.filter(v=>v.visualType==='photo'&&
      (selectedId?v.componentId===selectedId:!v.componentId&&v.assetId===asset.id));
    if(selectedPhotos.length||!selectedId)return selectedPhotos;
    return visuals.filter(v=>v.visualType==='photo'&&!v.componentId&&v.assetId===asset.id);
  },[visuals,selectedId,asset.id]);
  const drawingOptions=useMemo(()=>{
    const registered=visuals.filter(v=>v.visualType==='technical_2d'&&v.sourceProvider==='uploaded'&&v.assetId===asset.id);
    const exact=registered.filter(v=>selectedId?v.componentId===selectedId:!v.componentId);
    return exact.length||!selectedId?exact:registered.filter(v=>!v.componentId);
  },[visuals,selectedId,asset.id]);
  const currentVisual = useMemo(() => {
    if(mode==='photo'){
      // Explicit elevation selection never crosses machines or part scope.
      return photoOptions.find(v=>v.id===selectedPhotoId)
        ||photoOptions.find(v=>v.isPrimary)||photoOptions[0]||null;
    }
    if(mode==='technical2d'&&drawingOptions.length)return drawingOptions.find(v=>v.id===selectedDrawingId)||drawingOptions.find(v=>v.isPrimary)||drawingOptions[0];
    const target=visuals.filter(v=>v.visualType===desiredType&&
      (selectedId?v.componentId===selectedId:!v.componentId&&v.assetId===asset.id));
    return target.find(v=>v.sourceProvider==='specialist_ai'&&v.isPrimary)||target.find(v=>v.isPrimary)||target[0]||null;
  },[visuals,desiredType,selectedId,asset.id,mode,photoOptions,selectedPhotoId,drawingOptions,selectedDrawingId]);

  const fallbackImage = mode === 'photo' || (!selectedId && mode === 'realistic') ? asset.imageUrl || null : null;
  // Real factory photo bytes are plant-scoped and require an authenticated API fetch.
  // The browser cannot attach the app's bearer token to an ordinary <img> request.
  useEffect(()=>{
    if(!currentVisual||!['uploaded','specialist_ai'].includes(currentVisual.sourceProvider||''))return;
    let cancelled=false,objectUrl:string|null=null;
    const id=currentVisual.id;
    const responsePromise=currentVisual.sourceProvider==='specialist_ai'?api.getRaw('/api/component-visuals/specialist?id='+encodeURIComponent(id),{cache:'no-store'}):api.getRaw('/api/component-visuals/photo/'+encodeURIComponent(id),{cache:'no-store'});
    void responsePromise
      .then(async response=>{
        if(!response.ok)throw Error('Cannot load authorized factory photograph');
        const blob=await response.blob();
        const next=URL.createObjectURL(blob);
        if(cancelled){URL.revokeObjectURL(next);return;}
        objectUrl=next;
        setPrivatePhoto({id,url:next});
      }).catch(()=>{if(!cancelled)setPrivatePhoto(null);});
    return ()=>{cancelled=true;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[currentVisual?.id,currentVisual?.sourceProvider]);
  const imageUrl = currentVisual&&['uploaded','specialist_ai'].includes(currentVisual.sourceProvider||'')
    ? (privatePhoto?.id===currentVisual.id?privatePhoto.url:null)
    : currentVisual?.imageUrl || fallbackImage;
  const annotatable=supportsVisualMarkers(currentVisual);
  const illustration=Boolean(currentVisual&&isIllustrativeVisual(currentVisual));
  const markerSessionMatches=Boolean(currentVisual&&markerVisualId===currentVisual.id&&markerRevision===(currentVisual.hotspotData??null));
  const editingCurrent=markerEditing&&markerSessionMatches;
  const storedPhotoMarkers=useMemo(()=>{
    if(!currentVisual?.hotspotData||!supportsVisualMarkers(currentVisual))return [];
    try{
      const data=JSON.parse(currentVisual.hotspotData) as Array<{componentId:string;x:number;y:number}>;
      return Array.isArray(data)?data.filter(d=>d&&componentMap.has(d.componentId)&&
        (!isIllustrativeVisual(currentVisual)||(componentMap.get(d.componentId)?.parentId||null)===(currentVisual.componentId||null))&&
        Number.isFinite(d.x)&&d.x>=0&&d.x<=1&&Number.isFinite(d.y)&&d.y>=0&&d.y<=1):[];
    }catch{return [];}
  },[currentVisual,mode,componentMap]);
  useEffect(()=>{setPhotoMarkers(storedPhotoMarkers);setMarkerEditing(false);setMarkerTarget('');setMarkerVisualId(currentVisual?.id||null);setMarkerRevision(currentVisual?.hotspotData??null);markerContext.current={id:currentVisual?.id||null,revision:currentVisual?.hotspotData??null};setSuggestionNote('');},[storedPhotoMarkers,currentVisual?.id,currentVisual?.hotspotData]);
  const suggestIllustrationMarkers=async()=>{
    if(!illustration||!currentVisual||!markerSessionMatches||!imageUrl||suggestingMarkers||markersSaving)return;
    const target={id:currentVisual.id,revision:markerRevision};
    if(!await showConfirm({title:'Suggest illustration markers with AI vision?',description:'This sends the protected reference illustration and registered direct child names to the configured vision provider. Use only authorized or public inputs; the request consumes quota and may incur charges. Suggestions are not automatically saved or engineering-verified.',confirmLabel:'Request suggestions',tone:'warning'}))return;
    if(markerContext.current.id!==target.id||markerContext.current.revision!==target.revision)return;
    setSuggestingMarkers(true);setSuggestionNote('');
    try{
      const res=await api.patch<{id:string;expectedHotspotData:string|null;markers:Array<{componentId:string;x:number;y:number}>;note:string}>('/api/component-visuals/specialist',{id:target.id,expectedHotspotData:target.revision,authorized:true},{timeout:150000});
      if(!res.success||!res.data)throw Error(res.error||'No marker suggestions returned');
      if(markerContext.current.id!==target.id||markerContext.current.revision!==target.revision||res.data.id!==target.id||res.data.expectedHotspotData!==target.revision)return;
      // Preserve existing reviewed markers; model output only proposes missing
      // child positions. The engineer explicitly saves after inspection.
      const proposed=res.data.markers.filter(m=>componentMap.has(m.componentId));
      setPhotoMarkers(old=>[...old,...proposed.filter(m=>!old.some(x=>x.componentId===m.componentId))].slice(0,60));
      setMarkerEditing(true);
      setSuggestionNote(proposed.length+' provisional suggestions returned. Existing positions kept. Inspect and adjust before saving.');
    }catch(error){if(markerContext.current.id===target.id)toast.error(error instanceof Error?error.message:'Unable to suggest markers');}
    finally{setSuggestingMarkers(false);}
  };
  const savePhoto=async()=>{
    if(!/^https:\/\//i.test(photoUrl.trim())&&!photoUrl.trim().startsWith('/api/files/')){
      toast.error('Enter an approved HTTPS image URL or stored file URL');return;
    }
    setPhotoSaving(true);
    try{
      const res=await api.post<{id:string}>('/api/component-visuals',{assetId:asset.id,componentId:selectedId,
        visualType:'photo',title:photoTitle.trim()||'Verified factory photo',
        imageUrl:photoUrl.trim(),sourceProvider:'customer_supplied',
        cameraData:{viewpoint:photoViewpoint},isPrimary:true});
      if(!res.success)throw Error(res.error||'Cannot attach photo');
      toast.success('Factory photo registered; now place part markers on the image.');
      setPhotoUrl('');setPhotoTitle('');await loadData();setMode('photo');
      setSelectedPhotoId(res.data?.id||null);
    }catch(error){toast.error(error instanceof Error?error.message:'Cannot attach photo');}
    finally{setPhotoSaving(false);}
  };
  const uploadPhoto=async()=>{
    if(!photoFile){toast.error('Choose a factory photograph first');return;}
    if(!['image/jpeg','image/png','image/webp'].includes(photoFile.type)||photoFile.size>10*1024*1024){
      toast.error('Choose a JPEG, PNG or WebP photograph up to 10 MB');return;
    }
    setPhotoSaving(true);
    try{
      const form=new FormData();
      form.append('assetId',asset.id);
      if(selectedId)form.append('componentId',selectedId);
      form.append('title',photoTitle.trim()||photoFile.name);
      form.append('viewpoint',photoViewpoint);
      form.append('file',photoFile);
      const res=await api.post<{id:string}>('/api/component-visuals/upload',form,{timeout:60000});
      if(!res.success)throw Error(res.error||'Factory photograph upload failed');
      toast.success('Factory photo uploaded; link the actual registered assemblies using markers.');
      setPhotoTitle('');setPhotoFile(null);
      await loadData();setMode('photo');setSelectedPhotoId(res.data?.id||null);
    }catch(error){toast.error(error instanceof Error?error.message:'Photo upload failed');}
    finally{setPhotoSaving(false);}
  };
  const uploadDrawing=async()=>{
    if(!drawingFile||drawingReference.trim().length<12){toast.error('Choose a drawing and document its source, revision and authorization');return;}
    if(!['image/jpeg','image/png','image/webp'].includes(drawingFile.type)||drawingFile.size>10*1024*1024){toast.error('Choose a PNG, JPEG or WebP drawing up to 10 MB');return;}
    setPhotoSaving(true);
    try{
      const form=new FormData();
      form.append('assetId',asset.id);
      if(selectedId)form.append('componentId',selectedId);
      form.append('visualType','technical_2d');
      form.append('sourceReference',drawingReference.trim());
      form.append('title',drawingFile.name);
      form.append('file',drawingFile);
      const res=await api.post<{id:string}>('/api/component-visuals/upload',form,{timeout:60000});
      if(!res.success)throw Error(res.error||'Drawing upload failed');
      toast.success('Protected 2D drawing uploaded; link the actual parts.');
      setDrawingFile(null);setDrawingReference('');
      await loadData();setMode('technical2d');setSelectedDrawingId(res.data?.id||null);
    }catch(error){toast.error(error instanceof Error?error.message:'Drawing upload failed');}
    finally{setPhotoSaving(false);}
  };
  const saveMarkers=async()=>{
    if(!currentVisual||!supportsVisualMarkers(currentVisual)||!markerSessionMatches||markersSaving||suggestingMarkers)return;
    setMarkersSaving(true);
    try{
      const r=await api.patch('/api/component-visuals',{id:currentVisual.id,hotspotData:photoMarkers,expectedHotspotData:markerRevision});
      if(!r.success)throw Error(r.error||'Cannot save photo markers');
      toast.success(illustration?'Illustrative reference markers saved; not certified geometry':'Machine photo markers saved');setMarkerEditing(false);await loadData();
    }catch(error){toast.error(error instanceof Error?error.message:'Cannot save photo markers');}
    finally{setMarkersSaving(false);}
  };

  const drillChildren = selectedId ? (childrenByParent.get(selectedId) || []) : roots;
  const parentTarget = selected?.parentId ? componentMap.get(selected.parentId) || null : null;

  const renderDrillPanel = () => (
    <div data-testid="machine-drill-panel" className="relative mt-2 w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-white/10 bg-slate-950/90 p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-300">Drill into parts</div>
        {selectedId && (
          <Button variant="ghost" size="sm" className="h-6 px-2 text-[10px] text-slate-300 hover:text-white"
            onClick={() => setSelectedId(parentTarget?.id || null)}>
            Up one level
          </Button>
        )}
      </div>
      {drillChildren.length > 0 ? (
        <div className="max-h-48 space-y-1 overflow-y-auto overscroll-contain">
          {drillChildren.map((child) => (
            <button key={child.id} type="button" onClick={() => setSelectedId(child.id)}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-left text-[11px] text-slate-100 transition-colors hover:bg-cyan-500/15">
              <span className="min-w-0 flex-1 whitespace-normal break-words leading-relaxed">{child.name}<span className="block break-all text-[10px] text-slate-400">{child.componentCode}</span></span>
              <Badge variant="outline" className="shrink-0 border-slate-600 bg-slate-900/70 text-[9px] text-slate-300">{child.componentType}</Badge>
            </button>
          ))}
        </div>
      ) : (
        <div className="text-[10px] leading-relaxed text-slate-400">Lowest registered level reached. This item can still hold spare, PM, tool and work-order history.</div>
      )}
    </div>
  );

  const generateVisual = async () => {
    if(!canManagePhotos||generating)return;
    if(!await showConfirm({title:'Generate AI reference visual?',description:'This sends the machine description and technical context to the configured legacy image provider and may incur charges. Use only authorized data. The resulting illustration is not certified geometry.',confirmLabel:'Generate visual',tone:'warning'}))return;
    setGenerating(true);
    try {
      const res = await api.post('/api/component-visuals/generate', {
        assetId: asset.id,
        componentId: selectedId,
        visualType: desiredType,
      }, { timeout: 180_000 });
      if (!res.success) throw new Error(res.error || 'Generation failed');
      toast.success('AI visual generated');
      await loadData();
    } catch (error: any) {
      toast.error(error?.message || 'AI visual generation failed');
    } finally {
      setGenerating(false);
    }
  };

  const specs = safeJson(selected?.specification || asset.specification);
  const details = Object.entries(specs).slice(0, 8);

  if (loading) {
    return <div className="flex min-h-[240px] items-center justify-center sm:min-h-[520px]"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <section className={styles.shell} data-testid="machine-visual-workspace">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div className="min-w-0 text-xs text-muted-foreground"><strong className="text-foreground">Visual Parts Explorer</strong> · {asset.assetTag} · {components.length} registered items</div>
        <div className={styles.compactNavigation+' flex flex-wrap gap-1'} role="group" aria-label="Explorer panels">{(['canvas','hierarchy','details'] as const).map(panel=><Button key={panel} type="button" size="sm" variant={compactPanel===panel?'default':'outline'} aria-pressed={compactPanel===panel} onClick={()=>setCompactPanel(panel)}>{panel==='canvas'?'Drawing':panel==='hierarchy'?'Hierarchy':'Details'}</Button>)}</div>
        <Button type="button" size="sm" variant="outline" aria-pressed={wideCanvas} className={styles.expandButton} onClick={()=>{setCompactPanel('canvas');setWideCanvas(v=>!v);}}><Maximize2 className="mr-1 h-4 w-4"/>{wideCanvas?'Show side panels':'Expand drawing'}</Button>
      </div>
      <div className={styles.workspace} data-panel={compactPanel} data-expanded={wideCanvas} data-selection={selectionMode}>
      <Card className={styles.hierarchy+" min-w-0 border-0 shadow-sm flex min-h-0 flex-col overflow-hidden"}>
        <CardHeader className="px-3 pb-2 sm:px-6"><CardTitle className="text-sm flex items-center gap-2"><Network className="h-4 w-4" />Machine hierarchy</CardTitle></CardHeader>
        <CardContent className="px-2 pb-3 pt-0 flex min-h-0 flex-1 flex-col">
          <button type="button" onClick={() => {setSelectedId(null);setCompactPanel('canvas');}}
            className={'w-full rounded-lg border px-3 py-2 text-left cursor-pointer hover:bg-muted/60 ' + (selectedId === null ? 'border-primary bg-primary/5' : 'border-transparent')}>
            <div className="break-words text-xs font-semibold">{asset.name}</div>
            <div className="break-all text-[10px] text-muted-foreground">{asset.assetTag} · machine</div>
          </button>
          <div className="mt-1 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
            {roots.length > 0 ? roots.map((root) => (
              <HierarchyNode key={root.id} node={root} childrenByParent={childrenByParent}
                selectedId={selectedId} onSelect={id=>{setSelectedId(id);setCompactPanel('canvas');}}
                expandedIds={expandedIds} onToggle={toggleExpanded} />
            )) : (
              <div className="mx-1 mt-3 rounded-lg border border-dashed p-4 text-center">
                <Network className="mx-auto h-7 w-7 text-muted-foreground" />
                <div className="mt-2 text-xs font-semibold">No component hierarchy yet</div>
                <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                  Register verified assemblies, components and parts before drilling below the machine level. The asset-level Diagram, Engineering 2D and Exploded views remain available.
                </p>
                {onCommissionHierarchy && (
                  <Button type="button" variant="outline" size="sm" className="mt-3 h-7 text-[11px]" onClick={onCommissionHierarchy}>
                    <Layers3 className="mr-1.5 h-3.5 w-3.5" />Commission hierarchy
                  </Button>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className={styles.center+" w-full min-w-0 max-w-full border-0 shadow-sm"}>
        <CardHeader className="min-w-0 px-2 pb-2 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <CardTitle className="text-sm flex items-center gap-2"><Focus className="h-4 w-4" />Deep visual explorer</CardTitle>
              <div className="mt-1 flex min-w-0 max-w-full flex-wrap items-center gap-1 text-[11px] leading-snug text-muted-foreground">
                <button type="button" className="min-w-0 max-w-full whitespace-normal break-words text-left hover:text-foreground cursor-pointer" onClick={() => setSelectedId(null)}>{asset.name}</button>
                {path.map((item) => <React.Fragment key={item.id}><ChevronRight className="h-3 w-3 shrink-0" /><button type="button" className="min-w-0 max-w-full whitespace-normal break-words text-left hover:text-foreground cursor-pointer" onClick={() => setSelectedId(item.id)}>{item.name}</button></React.Fragment>)}
              </div>
            </div>

          </div>
        </CardHeader>
        <CardContent className="w-full min-w-0 max-w-full px-1.5 pt-0 sm:px-6">
          <Tabs value={mode} onValueChange={setMode} className="w-full min-w-0 max-w-full">
            <TabsList aria-label="Visual explorer modes" className="grid h-auto w-full min-w-0 max-w-full grid-cols-12 items-stretch gap-1 overflow-hidden p-1">
              <TabsTrigger value="model3d" className="col-span-4 min-w-0 h-full min-h-9 cursor-pointer flex-row flex-wrap justify-center gap-1 whitespace-normal break-words px-1 py-1.5 text-center text-xs leading-tight data-[state=active]:border-primary/40 data-[state=active]:text-primary"><Box className="h-3.5 w-3.5 shrink-0" /><span className="block w-full min-w-0 break-words">3D Model</span></TabsTrigger>
              <TabsTrigger value="photo" className="col-span-4 min-w-0 h-full min-h-9 cursor-pointer flex-row flex-wrap justify-center gap-1 whitespace-normal break-words px-1 py-1.5 text-center text-xs leading-tight data-[state=active]:border-primary/40 data-[state=active]:text-primary"><ImageIcon className="h-3.5 w-3.5 shrink-0"/><span className="block w-full min-w-0 break-words">Site Photo</span></TabsTrigger>
              <TabsTrigger value="site-scan" className="col-span-4 min-w-0 h-full min-h-9 cursor-pointer flex-row flex-wrap justify-center gap-1 whitespace-normal break-words px-1 py-1.5 text-center text-xs leading-tight data-[state=active]:border-primary/40 data-[state=active]:text-primary"><Box className="h-3.5 w-3.5 shrink-0"/><span className="block w-full min-w-0 break-words">Real 3D Scan</span></TabsTrigger>
              <TabsTrigger value="realistic" className="col-span-3 min-w-0 h-full min-h-9 cursor-pointer flex-row flex-wrap justify-center gap-1 whitespace-normal break-words px-1 py-1.5 text-center text-xs leading-tight data-[state=active]:border-primary/40 data-[state=active]:text-primary"><ImageIcon className="h-3.5 w-3.5 shrink-0" /><span className="block w-full min-w-0 break-words">AI Realistic</span></TabsTrigger>
              <TabsTrigger value="diagram" className="col-span-3 min-w-0 h-full min-h-9 cursor-pointer flex-row flex-wrap justify-center gap-1 whitespace-normal break-words px-1 py-1.5 text-center text-xs leading-tight data-[state=active]:border-primary/40 data-[state=active]:text-primary"><Network className="h-3.5 w-3.5 shrink-0" /><span className="block w-full min-w-0 break-words">Diagram</span></TabsTrigger>
              <TabsTrigger value="technical2d" className="col-span-3 min-w-0 h-full min-h-9 cursor-pointer flex-row flex-wrap justify-center gap-1 whitespace-normal break-words px-1 py-1.5 text-center text-xs leading-tight data-[state=active]:border-primary/40 data-[state=active]:text-primary"><Focus className="h-3.5 w-3.5 shrink-0" /><span className="block w-full min-w-0 break-words">Engineering 2D</span></TabsTrigger>
              <TabsTrigger value="exploded" className="col-span-3 min-w-0 h-full min-h-9 cursor-pointer flex-row flex-wrap justify-center gap-1 whitespace-normal break-words px-1 py-1.5 text-center text-xs leading-tight data-[state=active]:border-primary/40 data-[state=active]:text-primary"><Layers3 className="h-3.5 w-3.5 shrink-0" /><span className="block w-full min-w-0 break-words">Exploded</span></TabsTrigger>
              <TabsTrigger value="hierarchy3d" className="col-span-6 min-w-0 h-full py-2 text-xs">Hierarchy 3D</TabsTrigger>
              {canLinkAnatomy&&<TabsTrigger value="source-references" className="col-span-6 min-w-0 h-full py-2 text-xs">Engineering sources & references</TabsTrigger>}
            </TabsList>
            {tourOrder.length>0&&<div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <Button type="button" size="sm" variant="outline" onClick={nextTourPart}>Next assembly / part</Button>
              <Button type="button" size="sm" variant={tourActive?'default':'outline'} onClick={()=>{
                if(!tourActive&&tourOrder.findIndex(p=>p.id===selectedId)===tourOrder.length-1)setSelectedId(null);
                setTourActive(v=>!v);
              }}>{tourActive?'Stop guided tour':'Play guided tour'}</Button>
              <span className="text-muted-foreground">Step {Math.max(0,tourOrder.findIndex(x=>x.id===selectedId)+1)} / {tourOrder.length} · Uses registered hierarchy</span>
            </div>}
            {mode !== 'model3d' && mode!=='source-references' && mode!=='hierarchy3d' && (
              <div role="group" aria-label="Diagram zoom controls" className="mt-2 flex w-full min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-2 py-1.5">
                <span className="min-w-0 text-[10px] text-muted-foreground">Drag to pan · Pinch to zoom</span>
                <div className="flex shrink-0 items-center gap-1">
                  <Button type="button" variant="outline" size="icon" className="h-9 w-9" aria-label="Zoom out diagram"
                    onClick={() => setZoom((v) => Math.max(0.5, +(v - 0.2).toFixed(2)))}><ZoomOut className="h-4 w-4" /></Button>
                  <span aria-live="polite" className="min-w-11 text-center text-xs font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
                  <Button type="button" variant="outline" size="icon" className="h-9 w-9" aria-label="Zoom in diagram"
                    onClick={() => setZoom((v) => Math.min(4, +(v + 0.2).toFixed(2)))}><ZoomIn className="h-4 w-4" /></Button>
                  <Button type="button" variant="outline" size="sm" className="h-9 px-2" onClick={resetViewport}
                    aria-label="Fit diagram to screen"><RefreshCw className="mr-1 h-3.5 w-3.5" />Fit</Button>
                </div>
              </div>
            )}

            <TabsContent value="hierarchy3d" className="mt-3"><HierarchyReference3D components={components} selectedId={selectedId} onSelect={setSelectedId}/>{renderDrillPanel()}</TabsContent>
            {canLinkAnatomy&&<TabsContent value="source-references" className="mt-3"><EngineeringSourceWorkspace key={asset.id} assetId={asset.id} selectedComponent={selected} components={components} onComponentSelect={setSelectedId}/></TabsContent>}
            <TabsContent value="site-scan" className="mt-3 space-y-2">
              <SiteScanPanel assetId={asset.id} components={components}
                canManage={canLinkAnatomy} onComponentSelect={id=>handle3DComponentSelect(id,'site-scan-hotspot')}/>
            </TabsContent>
            <TabsContent value="model3d" className="mt-3 space-y-2">
              <div className="rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-[11px] leading-relaxed text-cyan-950">
                Smart Anatomy moves actual imported GLB/glTF mesh geometry for exploded views, without inventing hidden machine parts. A single-piece model cannot be disassembled. Only engineer-mapped meshes may become PM or repair targets; unverified geometry stays visual-only.
              </div>
              <PrivateCadUploader assetId={asset.id} canManage={canLinkAnatomy}
                selected={privateCadModel} onSelect={model=>{
                  if (privateCadModel?.id !== model?.id || privateCadModel?.isActive !== model?.isActive) {
                    setTwinRevision(previous => previous + 1);
                  }
                  setPrivateCadModel(model);
                  setInspectedAnatomy(null);
                  setImportedAnatomy([]);
                  setImportedAnatomyModelId(undefined);
                  setShowMappingSuggestions(false);
                }} />
              {canLinkAnatomy && privateCadModel?.isActive && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-700/50 bg-emerald-950/30 p-2">
                  <p className="text-xs text-emerald-200">
                    This CAD passed engineering review for inspection. Publish it to the existing asset Digital Twin scene when ready.
                  </p>
                  <Button size="sm" type="button" disabled={publishingCadScene}
                    onClick={()=>void publishReviewedCadScene()}>
                    {publishingCadScene?'Publishing approved CAD…':'Publish to asset 3D scene'}
                  </Button>
                </div>
              )}
              {privateCadModel && canViewPrivateCadTrace && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-700 bg-slate-950/95 p-2">
                  <p className="max-w-lg text-xs text-slate-300">
                    Source-verified maintenance evidence · registered parts, existing PM schedules,
                    work orders, spares and tools. Export is read-only and cannot authorize maintenance.
                  </p>
                  <Button size="sm" type="button" variant="outline"
                    data-testid="smart-anatomy-maintenance-trace-export"
                    disabled={exportingCadMaintenanceTrace}
                    onClick={() => void exportCadMaintenanceTrace()}>
                    {exportingCadMaintenanceTrace?'Verifying CAD links…':'Export CAD maintenance trace'}
                  </Button>
                </div>
              )}
              {privateCadModel ? (
                <div className="space-y-2">
                  <p className="rounded-lg border border-amber-600/50 bg-amber-950/50 p-2 text-xs text-amber-200">
                    Private imported CAD · {privateCadModel.name} · pending engineer review.
                    Link exact CAD nodes only to existing registered asset parts. This is not
                    an approved maintenance or disassembly instruction.
                  </p>
                  <DigitalTwinViewer
                    previewAssetModelId={privateCadModel.id}
                    modelUrl={privateCadModel.filePath}
                    bindings={privateBindings}
                    height={selectionMode ? '480px' : '620px'}
                    showSceneTree
                    dockSceneTree
                    showInfoPanel={false}
                    onComponentSelect={handle3DComponentSelect}
                    onAnatomySelection={onAnatomySelection}
                    onAnatomyMeshList={onAnatomyMeshList}
                    anatomyRevision={anatomyRevision}
                  />
                </div>
              ) : twinLoading ? (
                <div className="flex min-h-[480px] items-center justify-center rounded-xl border bg-slate-950">
                  <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
                </div>
              ) : twinId ? (
                <div className="overflow-hidden rounded-xl border bg-slate-950">
                  <DigitalTwinViewer
                    key={twinId+'-'+twinRevision}
                    twinId={twinId}
                    twinName={twinName}
                    assetId={asset.id}
                    height={selectionMode ? '480px' : '620px'}
                    showSceneTree
                    dockSceneTree
                    showInfoPanel={false}
                    onComponentSelect={handle3DComponentSelect}
                    onAnatomySelection={onAnatomySelection}
                    onAnatomyMeshList={onAnatomyMeshList}
                    anatomyRevision={anatomyRevision}
                  />
                </div>
              ) : (
                <div className="flex min-h-[480px] flex-col items-center justify-center rounded-xl border border-dashed bg-slate-950 p-8 text-center text-slate-400">
                  <Box className="h-10 w-10 text-cyan-400" />
                  <div className="mt-3 text-sm font-semibold text-slate-200">No 3D model commissioned for this machine</div>
                  <p className="mt-1 max-w-md text-xs leading-relaxed">Upload or link a GLB/glTF model in Digital Twin and bind its meshes to verified machine components. Diagram, Engineering 2D, Exploded and image views remain available now.</p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={()=>setDemoModel('pump')}>
                      Preview example pump
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={()=>setDemoModel('gearbox')}>
                      Preview example gearbox
                    </Button>
                  </div>
                  <p className="mt-2 max-w-md text-[11px] leading-relaxed text-amber-300">
                    Examples are original illustrative training geometry only, not this installed machine or manufacturer-approved CAD.
                  </p>
                </div>
              )}
              {!twinId && !twinLoading && !privateCadModel && demoModel && (
                <div className="space-y-2" data-testid="smart-anatomy-original-concept-demo">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-700 bg-amber-950/60 px-3 py-2 text-amber-100">
                    <p className="text-xs">Original conceptual {demoModel === 'pump'?'centrifugal pump':'conveyor gearbox'} anatomy · not linked to {asset.assetTag} or maintenance records</p>
                    <Button type="button" size="sm" variant="outline" onClick={()=>setDemoModel(null)}>Close example</Button>
                  </div>
                  <DigitalTwinViewer
                    modelUrl={demoModel==='pump'
                      ? '/smart-anatomy-demos/original-centrifugal-pump.glb'
                      : '/smart-anatomy-demos/original-conveyor-gearbox.glb'}
                    bindings={[]}
                    height={selectionMode ? '480px' : '620px'}
                    showSceneTree
                    dockSceneTree
                    showInfoPanel={false}
                  />
                  <p className="text-[11px] text-amber-800 dark:text-amber-200">
                    Each example has real separate CAD meshes for training interaction but is NOT a verified OEM drawing or safe disassembly plan.
                  </p>
                </div>
              )}
              {importedAnatomyModelId && importedAnatomy.length > 0 && (twinId || privateCadModel) && (
                <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  data-testid="smart-anatomy-mapping-coverage">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">CAD-to-asset mapping coverage</p>
                      <p className="text-xs text-slate-400">
                        {anatomyCoverage.linked.toLocaleString()} of {anatomyCoverage.total.toLocaleString()} imported mesh nodes linked
                        {' · '}{anatomyCoverage.visualOnly.toLocaleString()} visual only
                        {' · '}{anatomyCoverage.candidates.length} reviewable matches
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canLinkAnatomy && (
                        <Button size="sm" type="button" variant="outline"
                          onClick={exportAnatomyReview}>
                          Export mapping review CSV
                        </Button>
                      )}
                      <Button size="sm" type="button" variant="outline"
                        onClick={()=>setShowMappingSuggestions(show=>!show)}>
                        {showMappingSuggestions?'Hide proposals':'Review proposals'}
                      </Button>
                    </div>
                  </div>
                  {showMappingSuggestions && (
                    <div className="max-h-64 space-y-2 overflow-y-auto overscroll-contain">
                      {anatomyCoverage.candidates.length===0 ?
                        <p className="text-xs text-slate-400">No unambiguous name or part-code matches. Select CAD nodes manually in the 3D assembly tree.</p> :
                        anatomyCoverage.candidates.slice(0,50).map(candidate=>(
                          <div key={candidate.mesh.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-700 p-2">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold">{candidate.mesh.meshName}</p>
                              <p className="break-all font-mono text-[10px] text-slate-400">{candidate.mesh.path}</p>
                              <p className="text-xs text-cyan-300">
                                Suggested: {candidate.target.componentCode} · {candidate.target.name}
                                {' · '}{Math.round(candidate.confidence*100)}% text match
                              </p>
                            </div>
                            {canLinkAnatomy && <Button size="sm" type="button" variant="outline"
                              onClick={()=>{
                                setInspectedAnatomy({...candidate.mesh,modelId:importedAnatomyModelId});
                                setAnatomyTargetId(candidate.target.id);
                              }}>
                              Review proposed link
                            </Button>}
                          </div>
                        ))
                      }
                      {anatomyCoverage.candidates.length>50 && (
                        <p className="text-[11px] text-slate-400">
                          Showing the first 50 of {anatomyCoverage.candidates.length} proposals. Use the imported CAD tree to review other nodes.
                        </p>
                      )}
                      <p className="text-[11px] text-amber-300">
                        Suggestions compare source names to registered codes/descriptions. They are NOT verified mechanical identities and never save without a manager reviewing each link.
                      </p>
                    </div>
                  )}
                </div>
              )}
              {inspectedAnatomy && (twinId || privateCadModel) && (
                <div className="rounded-lg border border-slate-700 bg-slate-950 p-3 text-slate-100 space-y-2" data-testid="smart-anatomy-selected-node">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{inspectedAnatomy.meshName}</p>
                      <p className="break-all font-mono text-[11px] text-slate-400">
                        CAD source: {inspectedAnatomy.path}
                      </p>
                    </div>
                    <Badge variant="outline" className={inspectedAnatomy.verified ?
                      'border-emerald-500 text-emerald-300' : 'border-amber-500 text-amber-300'}>
                      {inspectedAnatomy.verified ? 'Linked to asset component' : 'Visual-only · unverified'}
                    </Badge>
                  </div>
                  {inspectedAnatomy.componentId && (
                    <p className="text-xs text-emerald-300">
                      Linked component: {componentMap.get(inspectedAnatomy.componentId)?.componentCode || inspectedAnatomy.componentId}
                    </p>
                  )}
                  {canLinkAnatomy && inspectedAnatomy.modelId &&
                    privateCadModel?.id === inspectedAnatomy.modelId && privateCadModel.isActive && (
                      <p className="text-xs text-amber-300">
                        Engineering-approved component mappings are locked. Upload a new CAD revision
                        for any further engineering changes.
                      </p>
                    )}
                  {canLinkAnatomy && inspectedAnatomy.modelId &&
                    !(privateCadModel?.id === inspectedAnatomy.modelId && privateCadModel.isActive) && (
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="min-w-56 flex-1 space-y-1">
                        <Label className="text-xs text-slate-300">Link this exact CAD node to a registered machine component</Label>
                        <Select value={anatomyTargetId} onValueChange={setAnatomyTargetId}>
                          <SelectTrigger className="border-slate-600 text-slate-100"><SelectValue placeholder="Select existing part or assembly"/></SelectTrigger>
                          <SelectContent>{components.map(component=>(
                            <SelectItem key={component.id} value={component.id}>
                              {component.componentCode} · {component.name}
                            </SelectItem>
                          ))}</SelectContent>
                        </Select>
                      </div>
                      <Button size="sm" type="button"
                        disabled={!anatomyTargetId || anatomyMappingSaving}
                        onClick={()=>void mapInspectedAnatomy()}>
                        {anatomyMappingSaving?'Saving link…':'Save component link'}
                      </Button>
                    </div>
                  )}
                  <p className="text-[11px] text-slate-400">
                    This is a mapping to an existing registered component, not certification of a manufacturer model or an approved disassembly procedure.
                  </p>
                </div>
              )}
            </TabsContent>

            <TabsContent value="diagram" className="mt-3 w-full min-w-0 max-w-full">
              <div className="relative w-full min-w-0 max-w-full">
                <EngineeringSchematic key={selectedId||asset.id} asset={asset} components={components} selectedId={selectedId} onSelect={setSelectedId} zoom={zoom} pan={pan} panHandlers={panHandlers} />
                {renderDrillPanel()}
              </div>
            </TabsContent>

            {['photo','realistic', 'technical2d', 'exploded'].map((tabMode) => (
              <TabsContent key={tabMode} value={tabMode} className="mt-3 space-y-2">
                {tabMode==='photo'&&<div className="space-y-2">
                  <p className="rounded-md border border-cyan-200 bg-cyan-50 p-2 text-xs text-cyan-950 dark:border-cyan-800 dark:bg-cyan-950/20 dark:text-cyan-100">
                    Factory/OEM photographs are factual references only for the photographed machine. Click marked assemblies to drill down; upload an OEM GLB model in 3D Model for actual mesh geometry and engineering explosions.
                  </p>
                  {photoOptions.length>0&&<div role="group" aria-label="Machine photograph elevations"
                    className="flex flex-wrap gap-2 rounded-md border p-2">
                    {photoOptions.map(photo=><Button key={photo.id} type="button" size="sm"
                      variant={currentVisual?.id===photo.id?'default':'outline'}
                      aria-pressed={currentVisual?.id===photo.id}
                      onClick={()=>{setSelectedPhotoId(photo.id);setMarkerEditing(false);setZoom(1);setPan({x:0,y:0});}}
                      className="max-w-full min-w-0 whitespace-normal break-words text-left h-auto py-2">
                      {machinePhotoViewLabel(photo.cameraData)} · {photo.title}
                    </Button>)}
                  </div>}
                  {canManagePhotos&&<div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-[145px] space-y-1"><Label className="text-xs">Photo elevation</Label>
                      <Select value={photoViewpoint} onValueChange={value=>setPhotoViewpoint(value as MachinePhotoViewpoint)}>
                        <SelectTrigger aria-label="Photograph elevation"><SelectValue/></SelectTrigger>
                        <SelectContent>{MACHINE_PHOTO_VIEWPOINTS.map(view=>
                          <SelectItem key={view} value={view}>{view==='other'?'Other / unspecified':view.charAt(0).toUpperCase()+view.slice(1)}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <Input className="min-w-0 flex-1 cursor-pointer" type="file" accept="image/jpeg,image/png,image/webp"
                      aria-label="Choose genuine factory or OEM machine photograph"
                      onChange={e=>setPhotoFile(e.target.files?.[0]||null)}/>
                    <Button type="button" size="sm" disabled={photoSaving||!photoFile} onClick={()=>void uploadPhoto()}>
                      {photoSaving?'Uploading...':'Upload real photo'}
                    </Button>
                    <span className="text-xs text-muted-foreground">JPEG/PNG/WebP up to 10 MB</span>
                  </div>}
                  {canManagePhotos&&<div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                    <Input aria-label="Approved photograph title" placeholder="Actual installation photo title" value={photoTitle} onChange={e=>setPhotoTitle(e.target.value)}/>
                    <Input aria-label="Approved photograph URL" placeholder="HTTPS URL to factory photograph or stored file" value={photoUrl} onChange={e=>setPhotoUrl(e.target.value)}/>
                    <Button type="button" size="sm" disabled={photoSaving||!photoUrl.trim()} onClick={()=>void savePhoto()}>
                      {photoSaving?'Saving...':'Attach photo'}
                    </Button>
                  </div>}
                  {canManagePhotos&&currentVisual?.visualType==='photo'&&<div className="flex flex-wrap items-end gap-2 rounded-md border p-2">
                    <div className="min-w-44 flex-1 space-y-1"><Label className="text-xs">Link photo hotspot to part</Label>
                      <Select value={markerTarget} onValueChange={setMarkerTarget}><SelectTrigger><SelectValue placeholder="Choose assembly or part"/></SelectTrigger>
                        <SelectContent>{components.map(c=><SelectItem key={c.id} value={c.id}>{c.componentCode} · {c.name}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <Button type="button" size="sm" variant="outline" disabled={!markerTarget} onClick={()=>setMarkerEditing(v=>!v)}>
                      {markerEditing?'Stop placing markers':'Place markers on photo'}
                    </Button>
                    <Button type="button" size="sm" disabled={markersSaving||photoMarkers.length===0} onClick={()=>void saveMarkers()}>
                      {markersSaving?'Saving...':'Save '+photoMarkers.length+' markers'}
                    </Button>
                    {markerEditing&&<p className="basis-full text-xs text-muted-foreground">Click the exact location of the selected part on the photo. Select another part to place its marker. Nothing is guessed from the picture.</p>}
                  </div>}
                </div>}
                {tabMode==='technical2d'&&<div className="space-y-2" data-testid="protected-drawing-workspace">
                  <p className="rounded-md border p-2 text-xs text-muted-foreground">Authorized engineering drawings and parts diagrams are 2D evidence, not machine photographs or certified 3D geometry. Document source, revision and permission; mark only known components.</p>
                  {drawingOptions.length>0&&<div role="group" aria-label="Protected 2D drawings" className="flex flex-wrap gap-2">
                    {drawingOptions.map(drawing=><Button key={drawing.id} type="button" size="sm" variant={currentVisual?.id===drawing.id?'default':'outline'} aria-pressed={currentVisual?.id===drawing.id}
                      className="h-auto max-w-full whitespace-normal break-words py-2 text-left"
                      onClick={()=>{setSelectedDrawingId(drawing.id);setMarkerEditing(false);setZoom(1);setPan({x:0,y:0});}}>{drawing.title}</Button>)}
                  </div>}
                  {canManagePhotos&&<div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <Input type="file" className="min-w-0" accept="image/jpeg,image/png,image/webp" aria-label="Choose authorized engineering drawing" onChange={e=>setDrawingFile(e.target.files?.[0]||null)}/>
                    <Input aria-label="Drawing source and revision" placeholder="Owner, drawing revision and authorization" value={drawingReference} onChange={e=>setDrawingReference(e.target.value)} maxLength={1000}/>
                    <Button type="button" size="sm" disabled={photoSaving||!drawingFile||drawingReference.trim().length<12} onClick={()=>void uploadDrawing()}>{photoSaving?'Uploading...':'Upload protected drawing'}</Button>
                  </div>}
                  {canManagePhotos&&currentVisual?.visualType==='technical_2d'&&currentVisual.sourceProvider==='uploaded'&&<div className="flex flex-wrap items-end gap-2 rounded-md border p-2">
                    <div className="min-w-0 flex-1 space-y-1"><Label className="text-xs">Link drawing hotspot to part</Label>
                      <Select value={markerTarget} onValueChange={setMarkerTarget}><SelectTrigger aria-label="Drawing marker component"><SelectValue placeholder="Choose assembly or part"/></SelectTrigger>
                        <SelectContent>{components.map(c=><SelectItem key={c.id} value={c.id}>{c.componentCode} · {c.name}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <Button type="button" size="sm" variant="outline" disabled={!markerTarget} onClick={()=>setMarkerEditing(v=>!v)}>{markerEditing?'Stop placing markers':'Place markers on drawing'}</Button>
                    <Button type="button" size="sm" disabled={markersSaving||photoMarkers.length===0} onClick={()=>void saveMarkers()}>{markersSaving?'Saving...':'Save '+photoMarkers.length+' markers'}</Button>
                  </div>}
                </div>}
                {illustration&&canManagePhotos&&markerSessionMatches&&<details className="rounded-md border p-2 text-xs" data-testid="illustration-marker-editor">
                  <summary className="cursor-pointer font-medium">Map component codes on AI illustration</summary>
                  <div className="mt-2 space-y-2"><p className="text-muted-foreground">Place or suggest one provisional marker per visible direct child. Positions are not verified installed geometry. Open an assembly to map its own children.</p>
                    <Button type="button" size="sm" variant="outline" disabled={suggestingMarkers||markersSaving||!imageUrl} onClick={()=>void suggestIllustrationMarkers()}>{suggestingMarkers?'Analyzing illustration…':'Suggest markers with AI vision'}</Button>
                    {suggestionNote&&<p role="status" className="text-xs text-muted-foreground">{suggestionNote}</p>}
                    <div className="flex flex-wrap items-end gap-2"><div className="min-w-0 flex-1 space-y-1"><Label>Registered direct child</Label><Select value={markerTarget} disabled={markersSaving||suggestingMarkers} onValueChange={setMarkerTarget}><SelectTrigger aria-label="Illustration marker component"><SelectValue placeholder="Choose child code"/></SelectTrigger><SelectContent>{components.filter(c=>(c.parentId||null)===(currentVisual?.componentId||null)).map(c=><SelectItem key={c.id} value={c.id}>{c.componentCode} · {c.name}</SelectItem>)}</SelectContent></Select></div>
                    <Button type="button" size="sm" variant="outline" disabled={!markerTarget||markersSaving||suggestingMarkers||!imageUrl} onClick={()=>setMarkerEditing(v=>!v)}>{editingCurrent?'Stop placing markers':'Place illustration marker'}</Button>
                    <Button type="button" size="sm" disabled={markersSaving||suggestingMarkers||!imageUrl} onClick={()=>void saveMarkers()}>{markersSaving?'Saving…':'Save illustration markers'}</Button></div>
                    {photoMarkers.map(m=><div key={m.componentId} className="flex items-center justify-between gap-2"><span className="min-w-0 break-all">{componentMap.get(m.componentId)?.componentCode} · {componentMap.get(m.componentId)?.name}</span><Button type="button" size="sm" variant="ghost" disabled={markersSaving||suggestingMarkers} onClick={()=>{setMarkerEditing(true);setPhotoMarkers(old=>old.filter(x=>x.componentId!==m.componentId));}}>Remove</Button></div>)}
                    <Button type="button" size="sm" variant="outline" disabled={markersSaving||suggestingMarkers} onClick={()=>void loadData()}>Reload saved markers</Button>
                  </div></details>}
                {(tabMode === 'realistic'||currentVisual?.sourceProvider==='specialist_ai') && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                    AI-generated reference visualization — not an OEM drawing or verified as-built photograph. Verify geometry, dimensions, clearances and procedures against approved engineering documents and the physical machine before maintenance.
                  </div>
                )}
                <div
                  className="relative min-h-[330px] overflow-hidden rounded-xl border bg-slate-950 cursor-grab active:cursor-grabbing touch-none sm:min-h-[500px]"
                  {...panHandlers}
                >
                  <div className="flex min-h-[330px] items-center justify-center p-2 sm:min-h-[500px] sm:p-6">
                    {imageUrl ? (
                      <div className="relative inline-block max-w-full select-none transition-transform duration-75"
                        style={{transform:`translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,transformOrigin:'center'}}>
                        <img src={imageUrl} alt={(selected?.name || asset.name) + (tabMode==='photo'?' verified photo':' visualization')}
                          className="block max-h-[760px] max-w-full object-contain" draggable={false}/>
                        {annotatable&&editingCurrent&&markerTarget&&!markersSaving&&!suggestingMarkers&&<button type="button"
                          className="absolute inset-0 z-10 cursor-crosshair bg-transparent" aria-label="Place hotspot at clicked image position"
                          onClick={e=>{
                            const bounds=e.currentTarget.getBoundingClientRect();
                            const x=(e.clientX-bounds.left)/bounds.width,y=(e.clientY-bounds.top)/bounds.height;
                            if(x>=0&&x<=1&&y>=0&&y<=1)setPhotoMarkers(v=>illustration?(v.length<60||v.some(m=>m.componentId===markerTarget)?[...v.filter(m=>m.componentId!==markerTarget),{componentId:markerTarget,x,y}]:v):v.length<60?[...v,{componentId:markerTarget,x,y}]:v);
                          }}/>}
                        {annotatable&&(editingCurrent?photoMarkers:storedPhotoMarkers).map((marker,i)=>
                          <button type="button" key={i} onClick={e=>{e.stopPropagation();if(editingCurrent){setMarkerTarget(marker.componentId);return;}setSelectedId(marker.componentId);setTourActive(false);}}
                            style={{left:(marker.x*100)+'%',top:(marker.y*100)+'%'}}
                            aria-label={'Inspect '+(componentMap.get(marker.componentId)?.name||'part')}
                            title={(componentMap.get(marker.componentId)?.componentCode||'')+' · '+(componentMap.get(marker.componentId)?.name||'Part')}
                            className={'absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white px-2 py-1 text-[11px] font-bold shadow-lg '+
                              (selectedId===marker.componentId?'bg-amber-500 text-black':'bg-cyan-500 text-slate-950')}>
                            {illustration?(componentMap.get(marker.componentId)?.componentCode||i+1):i+1}
                          </button>)}
                      </div>
                    ) : (currentVisual?.sourceProvider==='specialist_ai'||currentVisual?.sourceProvider==='uploaded'&&(tabMode==='photo'||tabMode==='technical2d')) ? (
                      <div className="flex max-w-sm flex-col items-center gap-2 p-8 text-center text-slate-300">
                        <Loader2 className="h-7 w-7 animate-spin text-cyan-400"/>
                        <p className="text-xs">{currentVisual?.sourceProvider==='specialist_ai'?'Loading protected AI illustration...':tabMode==='technical2d'?'Loading protected engineering drawing...':'Loading authorized factory photograph...'}</p>
                      </div>
                    ) : tabMode==='photo' ? (
                      <div className="flex max-w-sm flex-col items-center gap-2 p-8 text-center text-slate-300">
                        <ImageIcon className="h-9 w-9 text-cyan-400"/>
                        <p className="font-semibold">No as-built photo attached</p>
                        <p className="text-xs">Attach a real OEM/site photograph, then mark its known assembly locations for clickable drilling. Generic 3D boxes are not presented as the real machine.</p>
                      </div>
                    ) : tabMode === 'realistic' ? (
                      <div className="flex max-w-sm flex-col items-center gap-3 p-8 text-center text-slate-400">
                        <Sparkles className="h-10 w-10 text-cyan-400" />
                        <div className="text-sm font-semibold text-slate-200">No realistic visual yet</div>
                        <p className="text-xs">Generate an illustration for this exact {selected?.componentType || 'machine'} using an enabled image provider. Free-tier text and vision access does not establish image entitlement.</p>
                        <Button type="button" size="sm" variant="outline" onClick={()=>setMode('diagram')}>Open coded hierarchy drawing</Button>
                      </div>
                    ) : (
                      <ProgrammaticEngineeringView
                        asset={asset}
                        selected={selected}
                        childNodes={drillChildren}
                        exploded={tabMode === 'exploded'}
                        zoom={zoom}
                        pan={pan}
                        onSelect={setSelectedId}
                      />
                    )}
                  </div>

                </div>
                {renderDrillPanel()}
                {tabMode!=='photo'&&!(tabMode==='technical2d'&&currentVisual?.sourceProvider==='uploaded')&&canManagePhotos&&<SpecialistIllustrationControls key={asset.id+':'+(selectedId||'machine')+':'+desiredType} assetId={asset.id} componentId={selectedId} visualType={desiredType} onGenerated={loadData}/>}
                {canManagePhotos&&tabMode!=='photo'&&!(tabMode==='technical2d'&&currentVisual?.sourceProvider==='uploaded')&&<div className="flex flex-wrap justify-end gap-2">
                    <Button size="sm" onClick={generateVisual} disabled={generating} className="cursor-pointer">
                      {generating ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1.5 h-3.5 w-3.5" />}
                      {imageUrl ? 'Regenerate' : 'Generate AI visual'}
                    </Button>
                </div>}
              </TabsContent>
            ))}
          </Tabs>
        </CardContent>
      </Card>

      <div className={styles.details+" min-w-0 space-y-3"}>
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Target className="h-4 w-4" />Selected item</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div>
              <div className="break-words font-semibold">{selected?.name || asset.name}</div>
              <div className="break-all text-muted-foreground">{selected?.componentCode || asset.assetTag}</div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="outline" className={badgeClass(selected?.criticality || asset.criticality || undefined)}>{selected?.criticality || asset.criticality || 'medium'}</Badge>
              <Badge variant="outline">{selected?.componentType || 'machine'}</Badge>
              <Badge variant="outline">{selected?.lifecycleStatus || asset.status || 'operational'}</Badge>
            </div>
            {selected && (
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-2.5">
                <div title="Stored health estimate; not physical inspection certification"><div className="text-[10px] text-muted-foreground">Health estimate</div><div className="font-semibold">{componentHealthEstimate(selected)===null?'Not assessed':componentHealthEstimate(selected)+'%'}</div></div>
                <div><div className="text-[10px] text-muted-foreground">Runtime</div><div className="font-semibold">{selected.operatingHours.toLocaleString()} h</div></div>
                <div><div className="text-[10px] text-muted-foreground">PM schedules</div><div className="font-semibold">{detail?.pmSchedules?.length ?? selected._count?.pmSchedules ?? 0}</div></div>
                <div><div className="text-[10px] text-muted-foreground">Spare links</div><div className="font-semibold">{detail?.sparePartLinks?.length ?? selected._count?.sparePartLinks ?? 0}</div></div>
                <div><div className="text-[10px] text-muted-foreground">Tool requirements</div><div className="font-semibold">{detail?.toolRequirements?.length ?? selected._count?.toolRequirements ?? 0}</div></div>
                <div><div className="text-[10px] text-muted-foreground">WO automation</div><div className="font-semibold">{detail?.pmSchedules?.some((item) => item.autoGenerateWO) ? 'Enabled' : '—'}</div></div>
              </div>
            )}
            {(selected?.description || asset.description) && <p className="leading-relaxed text-muted-foreground">{selected?.description || asset.description}</p>}
          </CardContent>
        </Card>
        {selected && (
          <Card className="border-0 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <CalendarClock className="h-4 w-4" />Maintenance intelligence
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {detailLoading ? (
                <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading component maintenance links...</div>
              ) : (
                <>
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">Preventive maintenance</span>
                      <div className="flex items-center gap-2">
                        <a href="/#/pm-schedules" className="text-[11px] text-primary underline-offset-2 hover:underline"
                          aria-label="Open full PM schedules module">Open PM list</a>
                        <Badge variant="outline">{detail?.pmSchedules?.length || 0}</Badge>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      {(detail?.pmSchedules || []).slice(0, 5).map((schedule) => (
                        <div key={schedule.id} className="rounded-md border p-2">
                          <div className="font-medium">{schedule.title}</div>
                          <div className="mt-0.5 flex flex-wrap gap-1 text-[10px] text-muted-foreground">
                            <span>{schedule.frequencyType.replace(/_/g, ' ')} × {schedule.frequencyValue}</span>
                            <span>· {schedule.priority}</span>
                            {schedule.nextDueDate && <span>· Due {formatUiDate(schedule.nextDueDate)}</span>}
                          </div>
                        </div>
                      ))}
                      {!detail?.pmSchedules?.length && <div className="text-muted-foreground">No component-level PM schedule linked yet.</div>}
                    </div>
                  </div>

                  <div className="border-t pt-3">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold"><PackageCheck className="h-3.5 w-3.5" />Store-linked spares</span>
                      <div className="flex items-center gap-2">
                        <a href="/#/inventory-items" className="text-[11px] text-primary underline-offset-2 hover:underline"
                          aria-label="Open inventory items module">Open stock</a>
                        <Badge variant="outline">{detail?.sparePartLinks?.length || 0}</Badge>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      {(detail?.sparePartLinks || []).slice(0, 5).map((link) => (
                        <div key={link.id} className="flex items-start justify-between gap-3 rounded-md border p-2">
                          <div className="min-w-0">
                            <div className="break-words font-medium">{link.sparePartName}</div>
                            <div className="text-[10px] text-muted-foreground">{link.inventoryItem?.itemCode || link.sparePartCode}</div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="font-semibold">{link.inventoryItem ? link.inventoryItem.currentStock.toLocaleString() : '—'}</div>
                            <div className="text-[10px] text-muted-foreground">{link.inventoryItem?.unitOfMeasure || 'not linked'}</div>
                          </div>
                        </div>
                      ))}
                      {!detail?.sparePartLinks?.length && <div className="text-muted-foreground">No store spare linked to this component.</div>}
                    </div>
                  </div>

                  <div className="border-t pt-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-semibold"><Wrench className="h-3.5 w-3.5" />Required tools</span>
                      <Badge variant="outline">{detail?.toolRequirements?.length || 0}</Badge>
                    </div>
                    <div className="space-y-1.5">
                      {(detail?.toolRequirements || []).slice(0, 5).map((requirement) => (
                        <div key={requirement.id} className="flex items-start justify-between gap-3 rounded-md border p-2">
                          <div className="min-w-0">
                            <div className="truncate font-medium">{requirement.toolName}</div>
                            <div className="text-[10px] text-muted-foreground">{requirement.taskType.replace(/_/g, ' ')} · Qty {requirement.quantityRequired}</div>
                          </div>
                          <Badge variant="outline" className="shrink-0">{requirement.tool?.status || 'not linked'}</Badge>
                        </div>
                      ))}
                      {!detail?.toolRequirements?.length && <div className="text-muted-foreground">No tool requirement linked to this component.</div>}
                    </div>
                  </div>

                  <div className="border-t pt-3">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">Recent maintenance & work orders</span>
                      <div className="flex items-center gap-2">
                        <a href="/#/maintenance-work-orders" className="text-[11px] text-primary underline-offset-2 hover:underline"
                          aria-label="Open work orders module">Open WO list</a>
                        <Badge variant="outline">{(detail?.maintenanceHistory?.length || 0) + (detail?.workOrderComponents?.length || 0)}</Badge>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      {(detail?.maintenanceHistory || []).slice(0, 4).map((entry) => (
                        <div key={'history-' + entry.id} className="rounded-md border p-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate font-medium">{entry.workOrder?.woNumber ? entry.workOrder.woNumber + ' · ' : ''}{entry.maintenanceType.replace(/_/g, ' ')}</div>
                              <div className="mt-0.5 line-clamp-2 text-[10px] text-muted-foreground">{entry.description}</div>
                            </div>
                            {entry.workOrder?.status && <Badge variant="outline" className="shrink-0">{entry.workOrder.status}</Badge>}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1 text-[10px] text-muted-foreground">
                            {entry.completedAt && <span>{formatUiDate(entry.completedAt)}</span>}
                            {entry.durationMinutes != null && <span>· {entry.durationMinutes} min</span>}
                            {entry.performedBy?.fullName && <span>· {entry.performedBy.fullName}</span>}
                          </div>
                        </div>
                      ))}
                      {(detail?.workOrderComponents || [])
                        .filter((link) => !(detail?.maintenanceHistory || []).some((entry) => entry.workOrder?.id === link.workOrder.id))
                        .slice(0, 4)
                        .map((link) => (
                          <div key={'wo-' + link.id} className="flex items-start justify-between gap-3 rounded-md border p-2">
                            <div className="min-w-0">
                              <div className="truncate font-medium">{link.workOrder.woNumber} · {link.workOrder.title}</div>
                              <div className="text-[10px] text-muted-foreground">{link.workOrder.type} · linked component work</div>
                            </div>
                            <Badge variant="outline" className="shrink-0">{link.workOrder.status}</Badge>
                          </div>
                        ))}
                      {!detail?.maintenanceHistory?.length && !detail?.workOrderComponents?.length && (
                        <div className="text-muted-foreground">No maintenance or work-order history recorded for this component yet.</div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        )}
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Box className="h-4 w-4" />Technical specification</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {details.length ? details.map(([key, value]) => (
              <div key={key} className="flex items-start justify-between gap-3 text-xs">
                <span className="text-muted-foreground capitalize">{key.replace(/_/g, ' ')}</span>
                <span className="max-w-[150px] text-right font-medium">{typeof value === 'object' ? JSON.stringify(value) : String(value)}</span>
              </div>
            )) : <div className="text-xs text-muted-foreground">No structured specification available.</div>}
          </CardContent>
        </Card>
      </div>
      </div>
    </section>
  );
}
