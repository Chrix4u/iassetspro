'use client';

import React, { useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useNavigationStore } from '@/stores/navigationStore';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import type {NameResearch} from '@/lib/assets/name-first-research';
import {initialDraftSelection,type DraftPreview,type DraftSelection} from '@/lib/assets/machine-draft-preview';
import {MachineDraftReview} from '@/components/assets/MachineDraftReview';
import { ResponsiveDialog } from '@/components/shared/ResponsiveDialog';
import { AsyncSearchableSelect } from '@/components/ui/searchable-select';
import { FunctionalLocationPicker } from '@/components/assets/FunctionalLocationPicker';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Sparkles, Loader2, CheckCircle2, Building2, Wrench, Package,
  ClipboardList, Activity, Cpu, AlertTriangle, Layers, GitBranch,
  ChevronDown, ChevronRight, Box, Image, Zap,
} from 'lucide-react';

interface GenerateSummary {
  subsystems: number;
  components: number;
  bomEntries: number;
  componentRegistry: number;
  inventoryItems: number;
  pmTemplates: number;
  pmTasks: number;
  pmSchedules: number;
  digitalTwin: number;
  systemDiagram: number;
}

interface GenerateResult {
  asset: {
    id: string;
    name: string;
    assetTag: string;
    description: string;
    manufacturer: string;
    model: string;
    criticality: string;
    imageUrl?: string | null;
  };
  summary: GenerateSummary;
  research?:NameResearch;
  identityCandidates?:{manufacturer:string;model:string};
}

interface AIAssetGeneratorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

type GenStep = 'input' | 'generating' | 'review' | 'result';

export function AIAssetGenerator({ open, onOpenChange, onSuccess }: AIAssetGeneratorProps) {
  const [step, setStep] = useState<GenStep>('input');
  const [machineName, setMachineName] = useState('');
  const [machineCode, setMachineCode] = useState('');
  const [additionalContext, setAdditionalContext] = useState('');
  const [plantId, setPlantId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [functionalLocationId, setFunctionalLocationId] = useState('');
  const [acknowledgeUnverified, setAcknowledgeUnverified] = useState(false);
  const [publicNameResearch,setPublicNameResearch]=useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [preview,setPreview]=useState<DraftPreview|null>(null);
  // ResponsiveDialog swaps desktop/mobile containers. Keep reviewer edits in
  // this stable parent so a viewport change cannot discard a reviewed hierarchy.
  const [reviewSelection,setReviewSelection]=useState<DraftSelection>({assemblies:[],includePm:false});
  const requestSeq=useRef(0),inFlight=useRef(false);
  const [error, setError] = useState('');

  const reset = () => {
    requestSeq.current++;inFlight.current=false;
    setStep('input');
    setMachineName('');
    setMachineCode('');
    setAdditionalContext('');
    setPlantId('');
    setCategoryId('');
    setFunctionalLocationId('');
    setAcknowledgeUnverified(false);
    setPublicNameResearch(false);
    setGenerating(false);
    setProgress(0);
    setProgressLabel('');
    setResult(null);
    setPreview(null);
    setReviewSelection({assemblies:[],includePm:false});
    setError('');
  };

  const handleClose = (open: boolean) => {
    // Do not hide the outcome of an in-flight import that may create records.
    if (!open && step === 'review' && inFlight.current) return;
    if (!open) reset();
    onOpenChange(open);
  };

  const { navigate } = useNavigationStore();

  const handleGenerate = async (selection?:DraftSelection) => {
    if(generating||inFlight.current)return;
    if (!machineName.trim()) {
      toast.error('Please enter a machine name');
      return;
    }

    if (!plantId || !functionalLocationId) {
      toast.error('Select the machine plant and full installation location path');
      return;
    }
    if (!acknowledgeUnverified) {
      toast.error('Please acknowledge that AI-generated details must be verified by an engineer');
      return;
    }
    const seq=++requestSeq.current;inFlight.current=true;
    if(!selection)setStep('generating');
    setGenerating(true);
    setProgress(0);
    setProgressLabel(publicNameResearch?'Searching public engineering sources and preparing the draft…':'Preparing an engineering draft from the machine name…');
    setError('');

    try {
      const payload: any = { machineName: machineName.trim(), functionalLocationId, acknowledgeUnverified: true, confirmPublicNameResearch:publicNameResearch,action:selection?'commit':'preview',...(selection?{previewId:preview?.previewId,selection}:{}) };
      if (machineCode.trim()) payload.machineCode = machineCode.trim().toUpperCase();
      if (additionalContext.trim()) payload.additionalContext = additionalContext.trim();
      if (plantId) payload.plantId = plantId;
      if (categoryId) payload.categoryId = categoryId;

      const res = await api.post('/api/assets/ai-generate', payload, { timeout: 300_000, headers:{'x-plant-id':plantId} }); // The selected form plant must override the shell context.


      if(seq!==requestSeq.current)return;
      if(res.success&&res.data&&!selection){const next=res.data as DraftPreview;setPreview(next);setReviewSelection(initialDraftSelection(next.machine));setStep('review');return;}
      if (res.success && res.data) {
        setProgress(100);
        setProgressLabel('Complete!');
        setResult(res.data);
        setStep('result');
        toast.success(`AI draft "${res.data.asset.name}" saved. Verify before commissioning.`);
        onSuccess?.();
      } else {
        setError(res.error || 'Failed to generate asset');
        toast.error(res.error || 'AI generation failed');
        setStep(selection?'review':'input');
      }
    } catch (err: any) {
      if(seq!==requestSeq.current)return;
      setError(err.message || 'An unexpected error occurred');
      toast.error('AI generation failed');
      setStep(selection?'review':'input');
    } finally {
      if(seq===requestSeq.current){inFlight.current=false;setGenerating(false);}
    }
  };

  const totalItems = result
    ? Object.values(result.summary).reduce((a: number, b: any) => a + b, 0)
    : 0;

  return (
    <ResponsiveDialog open={open} onOpenChange={handleClose} size="wide"
      title={step==='input'?'AI Asset Generator':step==='generating'?'Generating engineering proposal':step==='review'?'Review proposed technical hierarchy':'Engineering Draft Created'}
      className="ai-machine-dialog [&_.responsive-dialog-body]:min-h-0 [&_.responsive-dialog-body]:min-w-0"
      footer={step==='input'?(<div className="flex w-full min-w-0 flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <Button variant="outline" onClick={() => handleClose(false)}>Cancel</Button>
            <Button
              onClick={()=>void handleGenerate()}
              disabled={!machineName.trim() || !plantId || !functionalLocationId || !acknowledgeUnverified || (!!machineCode.trim() && (machineCode.trim().length < 3 || !/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(machineCode.trim())))}
              className="min-w-0 h-auto min-h-9 whitespace-normal text-center bg-violet-600 hover:bg-violet-700 text-white gap-2"
            >
              <Sparkles className="h-4 w-4" />
              Generate engineering proposal
            </Button>
          </div>):step==='result'&&result?(<div className="flex w-full min-w-0 flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <Button variant="outline" onClick={() => handleClose(false)}>Close</Button>
            <Button
              onClick={() => {
                const assetId = result.asset.id;
                handleClose(false);
                navigate('assets-machines', { id: assetId });
              }}
              className="min-w-0 h-auto min-h-9 whitespace-normal text-center bg-emerald-600 hover:bg-emerald-700 text-white gap-2"
            >
              <CheckCircle2 className="h-4 w-4" />
              Review Asset & Location
            </Button>
          </div>):undefined}>
      {/* ── STEP 1: Input ── */}
      {step === 'input' && (
        <>
          <div className="min-w-0 space-y-1.5 mb-4">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 shrink-0 rounded-lg bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center">
                <Sparkles className="h-4.5 w-4.5 text-violet-600 dark:text-violet-400" />
              </div>
              <div>
                <p className="text-sm font-medium">Machine details</p>
                <p className="text-sm text-muted-foreground">Enter machine details to create an unverified engineering draft</p>
              </div>
            </div>
          </div>

          <div className="grid gap-4 py-2">
            {/* Machine name */}
            <div className="space-y-2">
              <Label htmlFor="ai-machine-name" className="text-sm font-medium">Machine Name *</Label>
              <Input
                id="ai-machine-name" placeholder="e.g., CNC Lathe Machine, Rotary Screen Printing Machine, Air Compressor..."
                value={machineName}
                maxLength={180}
                onChange={e => setMachineName(e.target.value)}
                className="text-base h-11"
                onKeyDown={e => e.key === 'Enter' && handleGenerate()}
              />
              <p className="text-xs text-muted-foreground">
                Be specific for best results — include type, brand, or model if known
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="ai-machine-code" className="text-sm font-medium">Internal Machine Code (optional)</Label>
              <Input
                id="ai-machine-code" placeholder="e.g. ST-001"
                value={machineCode}
                onChange={event => setMachineCode(event.target.value.toUpperCase())}
                maxLength={40}
                className="h-11 font-mono"
              />
              {machineCode.trim() ? (
                /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(machineCode.trim()) && machineCode.trim().length >= 3 ? (
                  <p className="text-xs text-muted-foreground">
                    Code preview: {machineCode.trim()} → {machineCode.trim()}-A01 → {machineCode.trim()}-A01-C01 → {machineCode.trim()}-A01-C01-P01.
                    Assemblies, components and proposed parts receive derived internal codes; genuine OEM numbers remain separate.
                  </p>
                ) : (
                  <p role="alert" className="text-xs text-red-600">
                    Use 3–40 letters/numbers in groups separated by hyphens.
                  </p>
                )
              ) : (
                <p className="text-xs text-muted-foreground">An AI-prefixed machine code will be generated unless you enter your own unique code.</p>
              )}
            </div>

            <div className="flex items-start gap-2 rounded-md border bg-muted/30 p-3">
              <Checkbox id="public-machine-research" checked={publicNameResearch} onCheckedChange={v=>setPublicNameResearch(v===true)} className="mt-0.5"/>
              <label htmlFor="public-machine-research" className="text-sm cursor-pointer"><span className="font-medium">Research this public machine name automatically</span><span className="block text-xs text-muted-foreground mt-1">Send only the public name/model above to the configured research provider (Gemini or Z.ai). Do not include confidential identifiers. Google grounded research is displayed for this session only, not stored or used as an engineering database. Search may consume quota or incur charges. Leave unchecked to use the text model without web research.</span></label>
            </div>
            <p className="text-xs text-muted-foreground">AI generation sends the machine name and optional context to the configured intelligence provider. For free-tier Gemini, enter public/non-confidential information only. No paid image generation is triggered here.</p>
            {/* Additional context */}
            <div className="space-y-2">
              <Label htmlFor="ai-additional-context" className="text-sm font-medium">Additional Context (optional)</Label>
              <Textarea
                id="ai-additional-context" placeholder="e.g., Public model name, 8-color configuration, published manufacturer specifications..."
                value={additionalContext}
                onChange={e => setAdditionalContext(e.target.value)}
                rows={3}
              />
            </div>

            <Separator className="my-1" />

            {/* Plant & Category */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Plant</Label>
                <AsyncSearchableSelect
                  value={plantId}
                  onValueChange={value => { setPlantId(value); setFunctionalLocationId(''); }}
                  fetchOptions={async () => {
                    const res = await api.get('/api/plants');
                    if (res.success && res.data) {
                      return (Array.isArray(res.data) ? res.data : []).map((p: any) => ({
                        value: p.id,
                        label: p.name,
                        group: p.city || p.location || undefined,
                      }));
                    }
                    return [];
                  }}
                  placeholder="Select plant..."
                  searchPlaceholder="Search plants..."
                />
              </div>
              <div className="space-y-1.5">
                <Label>Category</Label>
                <AsyncSearchableSelect
                  value={categoryId}
                  onValueChange={setCategoryId}
                  fetchOptions={async () => {
                    const res = await api.get('/api/asset-categories');
                    if (res.success && res.data) {
                      return (Array.isArray(res.data) ? res.data : []).map((c: any) => ({
                        value: c.id,
                        label: c.name,
                      }));
                    }
                    return [];
                  }}
                  placeholder="Select category..."
                  searchPlaceholder="Search categories..."
                />
              </div>
            </div>
            {plantId && (
              <FunctionalLocationPicker
                plantId={plantId}
                value={functionalLocationId}
                onValueChange={setFunctionalLocationId}
                label="Installation Location Path *"
                placeholder="Select the full coded machine installation path"
              />
            )}
            <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-100">
              <Checkbox
                id="ai-draft-acknowledgment"
                checked={acknowledgeUnverified}
                onCheckedChange={value => setAcknowledgeUnverified(value === true)}
                className="mt-0.5"
              />
              <label htmlFor="ai-draft-acknowledgment" className="cursor-pointer text-xs leading-relaxed">
                I understand AI-generated machine details and illustrations are unverified suggestions, not manufacturer/OEM evidence. The asset will remain on standby, and no AI PM schedule will generate a work order until reviewed and activated.
              </label>
            </div>
          </div>

          {/* What gets generated */}
          <div className="mt-4 p-3 rounded-lg bg-muted/50 border">
            <p className="text-xs font-medium text-muted-foreground mb-2">AI will automatically generate:</p>
            <div className="flex flex-wrap gap-1.5">
              {[
                { icon: Layers, label: 'Sub-systems & Components' },
                { icon: GitBranch, label: 'Bill of Materials' },
                { icon: Cpu, label: 'Component Registry' },
                { icon: Package, label: 'Spare Parts Inventory' },
                { icon: ClipboardList, label: 'PM Templates & Schedules' },
                { icon: Activity, label: 'Digital Twin' },
                { icon: Box, label: 'Interactive System Diagram' },
                { icon: Image, label: 'Illustration options after registration' },
                { icon: Zap, label: 'Optional 3D reference' },
              ].map(item => (
                <Badge key={item.label} variant="secondary" className="text-[10px] gap-1 py-0.5">
                  <item.icon className="h-2.5 w-2.5" />
                  {item.label}
                </Badge>
              ))}
            </div>
          </div>

          {/* Error */}
          {error && (
            <div className="mt-3 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-sm">
              {error}
            </div>
          )}


        </>
      )}

      {/* ── STEP 2: Generating (Loading) ── */}
      {step === 'generating' && (
        <div className="flex flex-col items-center justify-center py-12 gap-6">
          <div className="relative">
            <div className="h-20 w-20 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center animate-pulse">
              <Sparkles className="h-10 w-10 text-violet-600 dark:text-violet-400" />
            </div>
            <div className="absolute -bottom-1 -right-1 h-7 w-7 rounded-full bg-violet-600 flex items-center justify-center">
              <Loader2 className="h-4 w-4 text-white animate-spin" />
            </div>
          </div>

          <div className="text-center space-y-2 max-w-sm">
            <h3 className="text-lg font-semibold">AI is Building Your Asset</h3>
            <p className="text-sm text-muted-foreground">{progressLabel}</p>
          </div>

          <div className="w-full max-w-xs space-y-2">
            <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full w-1/3 animate-pulse rounded-full bg-violet-600"/></div>
            <p className="text-xs text-muted-foreground text-center">{progress===100?'Complete':'Waiting for server result'}</p>
          </div>

          <p className="text-xs text-muted-foreground max-w-xs text-center">
            The AI is drafting possible sub-systems, components, spare parts and inactive PM proposals. Manufacturer accuracy and maintenance limits require engineering verification.
          </p>
        </div>
      )}

      {step==='review'&&preview&&<MachineDraftReview key={preview.previewId} preview={preview} selection={reviewSelection} setSelection={setReviewSelection} busy={generating} error={error} onBack={()=>{setPreview(null);setError('');setStep('input');}} onCommit={selection=>void handleGenerate(selection)}/>}
      {/* ── STEP 3: Result ── */}
      {step === 'result' && result && (
        <>
          <div className="space-y-1.5 mb-4">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 shrink-0 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
                <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <p className="text-sm font-medium">Draft saved successfully</p>
                <p className="text-sm text-muted-foreground">AI generated {totalItems} records for this asset</p>
              </div>
            </div>
          </div>

          <div data-testid="ai-machine-result" className="grid min-w-0 grid-cols-1 gap-4 py-2 [overflow-wrap:anywhere]">
              {/* Asset info card */}
              <Card className="border-0 shadow-sm bg-gradient-to-br from-violet-50 to-emerald-50 dark:from-violet-950/20 dark:to-emerald-950/20">
                <CardContent className="p-4">
                  {result.asset.imageUrl && (
                    <div className="mb-3 rounded-xl overflow-hidden border bg-white dark:bg-card">
                      <img 
                        src={result.asset.imageUrl} 
                        alt={result.asset.name}
                        className="w-full h-auto max-h-64 object-contain"
                      />
                    </div>
                  )}
                  <div className="flex items-start gap-3">
                    <div className="h-12 w-12 rounded-xl bg-white dark:bg-card shadow-sm flex items-center justify-center shrink-0">
                      <Building2 className="h-6 w-6 text-violet-600" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="min-w-0 font-semibold text-base whitespace-normal [overflow-wrap:anywhere]">{result.asset.name}</h3>
                      <p className="text-xs text-muted-foreground font-mono mt-0.5 [overflow-wrap:anywhere]">{result.asset.assetTag}</p>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {result.asset.manufacturer && (
                          <Badge variant="outline" className="max-w-full whitespace-normal [overflow-wrap:anywhere] text-[10px]">{result.asset.manufacturer}</Badge>
                        )}
                        {result.asset.model && (
                          <Badge variant="outline" className="max-w-full whitespace-normal [overflow-wrap:anywhere] text-[10px]">{result.asset.model}</Badge>
                        )}
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${
                            result.asset.criticality === 'critical'
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : result.asset.criticality === 'high'
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-sky-50 text-sky-700 border-sky-200'
                          }`}
                        >
                          {result.asset.criticality?.toUpperCase()}
                        </Badge>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {result.research&&<Card><CardContent className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Machine identity & public sources</h3><Badge variant="outline">{result.research.status.replaceAll('-',' ')}</Badge></div>
                <p className="text-xs text-muted-foreground">{result.research.note}</p>
                <div className="grid min-w-0 grid-cols-1 gap-2 text-sm md:grid-cols-2 [&>*]:min-w-0"><div>Manufacturer candidate: <strong>{result.identityCandidates?.manufacturer||'Unknown'}</strong></div><div>Model candidate: <strong>{result.identityCandidates?.model||'Unknown'}</strong></div></div>
                <p className="text-xs text-muted-foreground">Candidates are not confirmed nameplate values. This is not an OEM-certified hierarchy.</p>
                {result.research.candidates.map(source=><div key={source.url} className="border rounded-md p-2 min-w-0"><a href={source.url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-primary underline break-words">{source.title}</a><p className="text-xs text-muted-foreground break-words">{source.host} · {source.kind}</p><p className="text-xs mt-1 break-words">{source.snippet}</p></div>)}
              </CardContent></Card>}
              {/* Summary grid */}
              <div className="grid min-w-0 grid-cols-2 gap-2 md:grid-cols-3">
                {[
                  { icon: Layers, label: 'Sub-systems', value: result.summary.subsystems, color: 'text-blue-600' },
                  { icon: Wrench, label: 'Components', value: result.summary.components, color: 'text-indigo-600' },
                  { icon: GitBranch, label: 'BOM Entries', value: result.summary.bomEntries, color: 'text-emerald-600' },
                  { icon: Cpu, label: 'Component Registry', value: result.summary.componentRegistry, color: 'text-violet-600' },
                  { icon: Package, label: 'Spare Parts', value: result.summary.inventoryItems, color: 'text-amber-600' },
                  { icon: ClipboardList, label: 'PM Tasks', value: result.summary.pmTasks, color: 'text-teal-600' },
                  { icon: AlertTriangle, label: 'PM Templates', value: result.summary.pmTemplates, color: 'text-orange-600' },
                  { icon: Activity, label: 'PM Schedules', value: result.summary.pmSchedules, color: 'text-pink-600' },
                  { icon: Activity, label: 'Digital Twin', value: result.summary.digitalTwin, color: 'text-cyan-600' },
                  { icon: Box, label: 'System Diagram', value: result.summary.systemDiagram, color: 'text-fuchsia-600' },
                ].map(s => (
                  <div key={s.label} className="flex min-w-0 items-center gap-2.5 p-2.5 rounded-lg bg-muted/50 border">
                    <s.icon className={`h-4 w-4 ${s.color} shrink-0`} />
                    <div className="min-w-0">
                      <p className="text-lg font-bold leading-none">{s.value}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">{s.label}</p>
                    </div>
                  </div>
                ))}
              </div>

              <Card className="border-0 shadow-sm py-0">
                <CardContent className="p-4 space-y-2">
                  <h4 className="text-sm font-semibold">Engineering visualization</h4>
                  <p className="text-xs text-muted-foreground">Open the registered machine and select Visual Explorer. Explore the hierarchy in 3D, retain authorized images and engineering references, map reference hotspots, or load genuine CAD for independent review. No AI-generated model can replace verified manufacturer geometry.</p>
                  <Badge variant="outline">No additional generation charge</Badge>
                </CardContent>
              </Card>

              {/* What you can do now */}
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800">
                <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400 mb-1.5">What you can do now:</p>
                <ul className="text-xs text-emerald-600 dark:text-emerald-500 space-y-0.5">
                  <li>• Retain authorized machine photographs and manufacturer reference images</li>
                  <li>• Explore the interactive system diagram with all labeled components</li>
                  <li>• Check the Bill of Materials and spare parts inventory</li>
                  <li>• Review and approve draft PM schedules before activation</li>
                  <li>• Explore the digital twin configuration</li>
                  <li>• Confirm the installed configuration before maintenance commissioning</li>
                </ul>
              </div>
          </div>


        </>
      )}
    </ResponsiveDialog>
  );
}
