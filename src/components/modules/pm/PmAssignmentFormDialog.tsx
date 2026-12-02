'use client';

import React, { useCallback, useRef, useState } from 'react';
import { Check, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import type { PmTaskType } from '@/lib/pm-task';
import {
  clearPmAssignmentConditionBinding,
  formatPmAssignmentEstimatedTime,
  pmAssignmentDraftFromApi,
  pmAssignmentDraftFromMaster,
  pmAssignmentTaskPayload,
  totalPmAssignmentEstimatedMinutes,
  validatePmAssignmentTaskDraft,
  type PmAssignmentTaskDraft,
} from '@/lib/pm-assignment-draft';
import type { PmAssignmentTargetGroup } from '@/lib/pm-assignment-target-list';
import { PmAssignmentTaskPlanner } from '@/components/modules/pm/PmAssignmentTaskPlanner';
import { PmTargetTreePicker, type PmTargetAsset } from '@/components/modules/pm/PmTargetTreePicker';
import { ResponsiveDialog } from '@/components/shared/ResponsiveDialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { AsyncSearchableSelect } from '@/components/ui/searchable-select';

type PmAssignmentAuthoringStep = 'tasks' | 'triggers';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
  editTarget?: PmAssignmentTargetGroup | null;
  initialStep?: PmAssignmentAuthoringStep;
  replacementAsset?: PmTargetAsset|null;
  replacementTitle?:string;
}

export function PmAssignmentFormDialog({ open, onOpenChange, onSaved, editTarget = null, initialStep = 'tasks',replacementAsset=null,replacementTitle }: Props) {
  const [assetId, setAssetId] = useState('');
  const [assetCache, setAssetCache] = useState<Record<string, PmTargetAsset>>({});
  const [componentId, setComponentId] = useState<string | null>(null);
  const [technicalPath, setTechnicalPath] = useState<Array<{ id: string; name: string; componentCode?: string | null }>>([]);
  const [targetConfirmed, setTargetConfirmed] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [tasks, setTasks] = useState<PmAssignmentTaskDraft[]>([]);
  const [templateLoading, setTemplateLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<PmAssignmentAuthoringStep>(initialStep);
  const [taskPickerOpen, setTaskPickerOpen] = useState(false);
  const [taskToolbarVisible, setTaskToolbarVisible] = useState(true);
  const reportTaskToolbarVisible = useCallback((visible: boolean) => setTaskToolbarVisible(visible), []);
  const templateSequence = useRef(0);

  const asset = assetCache[assetId] || null;
  const totalEstimatedMinutes = totalPmAssignmentEstimatedMinutes(tasks);
  const totalEstimatedLabel = formatPmAssignmentEstimatedTime(totalEstimatedMinutes);

  const reset = useCallback(() => {
    setAssetId('');
    setComponentId(null);
    setTechnicalPath([]);
    setTargetConfirmed(false);
    setTemplateId('');
    setTasks([]);
    setTemplateLoading(false);
    setStep(initialStep);
    setTaskPickerOpen(false);
    setTaskToolbarVisible(true);
  }, [initialStep]);

  React.useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  React.useEffect(() => {
    if (!open || editTarget) return;
    setStep(initialStep);
  }, [editTarget, initialStep, open]);

  React.useEffect(()=>{
    if(!open||editTarget||!replacementAsset)return;
    setAssetCache(current=>({...current,[replacementAsset.id]:replacementAsset}));setAssetId(replacementAsset.id);setComponentId(null);setTechnicalPath([]);setTargetConfirmed(false);setTemplateId('');setTasks([]);setStep('tasks');
  },[open,editTarget,replacementAsset]);

  React.useEffect(() => {
    if (!open || !editTarget) return;
    const editAsset: PmTargetAsset = { id: editTarget.asset.id, name: editTarget.asset.name, assetTag: editTarget.asset.assetTag || '' };
    setAssetCache((current) => ({ ...current, [editAsset.id]: editAsset }));
    setAssetId(editTarget.assetId);
    setComponentId(editTarget.componentId);
    setTechnicalPath([]);
    setTargetConfirmed(true);
    setTemplateId('');
    setTasks(editTarget.assignments.map((assignment, index) => pmAssignmentDraftFromApi(assignment, index)));
    setStep(initialStep);
  }, [editTarget, initialStep, open]);

  const fetchAssets = async (query: string) => {
    const assets: any[] = [];
    let page = 1;
    let totalPages = 1;
    do {
      const response = await api.get(`/api/assets?search=${encodeURIComponent(query)}&page=${page}&limit=100`);
      if (!response.success) break;
      if (Array.isArray(response.data)) assets.push(...response.data);
      const reportedTotalPages = Number(response.pagination?.totalPages || 1);
      totalPages = Number.isFinite(reportedTotalPages) && reportedTotalPages > 0
        ? Math.min(reportedTotalPages, 1000)
        : 1;
      page += 1;
    } while (page <= totalPages);

    const next: Record<string, PmTargetAsset> = {};
    for (const item of assets) {
      next[item.id] = {
        id: item.id,
        name: item.name,
        assetTag: item.assetTag,
        location: item.location,
        functionalLocation: item.functionalLocation,
        description: item.description,
        imageUrl: item.imageUrl,
        manufacturer: item.manufacturer,
        model: item.model,
        criticality: item.criticality,
        status: item.status,
        specification: item.specification,
      };
    }
    setAssetCache((current) => ({ ...current, ...next }));
    return assets.map((item) => ({ value: item.id, label: `${item.name} [${item.assetTag}]`, badge: item.status }));
  };

  const fetchTemplates = async (query: string) => {
    const response = await api.get('/api/pm-templates?active=true');
    if (!response.success || !Array.isArray(response.data)) return [];
    const needle = query.trim().toLowerCase();
    return (response.data as any[])
      .filter((template) => !needle || String(template.title || '').toLowerCase().includes(needle))
      .map((template) => ({
        value: template.id,
        label: `${template.title} · ${template._count?.tasks ?? 0} task${template._count?.tasks === 1 ? '' : 's'}`,
        badge: template.type,
      }));
  };

  const loadTemplate = async (nextTemplateId: string) => {
    setTemplateId(nextTemplateId);
    if (!nextTemplateId) {
      setTasks([]);
      return;
    }
    setTemplateLoading(true);
    try {
      const response = await api.get(`/api/pm-templates/${encodeURIComponent(nextTemplateId)}`);
      if (!response.success || !response.data) throw new Error(response.error || 'Failed to load PM template');
      const templateTasks = Array.isArray((response.data as any).tasks) ? (response.data as any).tasks : [];
      const rows = templateTasks
        .filter((task: any) => task.pmTaskId && task.masterTaskNumber !== null && task.discipline && task.masterIsActive !== false)
        .map((task: any, index: number) => {
          templateSequence.current += 1;
          return pmAssignmentDraftFromMaster({
            id: String(task.pmTaskId),
            taskNumber: Number(task.masterTaskNumber),
            description: String(task.description || ''),
            taskType: String(task.discipline) as PmTaskType,
            isActive: task.masterIsActive !== false,
          }, `${task.pmTaskId}:template:${templateSequence.current}:${index}`);
        });
      setTasks(rows);
      const skipped = templateTasks.length - rows.length;
      toast.success(`Loaded ${rows.length} task${rows.length === 1 ? '' : 's'} from template${skipped ? ` · ${skipped} inactive/legacy skipped` : ''}`);
    } catch (error) {
      setTemplateId('');
      toast.error(error instanceof Error ? error.message : 'Failed to load PM template');
    } finally {
      setTemplateLoading(false);
    }
  };

  const changeAsset = (nextAssetId: string) => {
    setAssetId(nextAssetId);
    setComponentId(null);
    setTechnicalPath([]);
    setTargetConfirmed(false);
    setTemplateId('');
    setTasks([]);
    setStep('tasks');
  };

  const continueToTriggers = () => {
    if (!assetId) {
      toast.error('Select an asset');
      return;
    }
    if(!componentId||(editTarget&&editTarget.component?.componentType!=='part')){toast.error('Select a registered part. Legacy non-part schedules must be reviewed, retired and recreated for the correct part.');return;}
    if (!targetConfirmed) {
      toast.error('Select a PM target and confirm it');
      return;
    }
    if (tasks.length === 0) {
      toast.error('Load a Task Template or add at least one Task Library task');
      return;
    }
    setStep('triggers');
  };

  const save = async () => {
    if (!assetId) {
      toast.error('Select an asset');
      return;
    }
    if(!componentId||(editTarget&&editTarget.component?.componentType!=='part')){toast.error('A registered part is required. Review the legacy target before recreating its tasks.');return;}
    if (!targetConfirmed) {
      toast.error('Select a PM target and confirm it');
      return;
    }
    if (tasks.length === 0) {
      toast.error('Load a Task Template or add at least one Task Library task');
      return;
    }
    for (const task of tasks) {
      const error = validatePmAssignmentTaskDraft(task);
      if (error) {
        toast.error(error);
        return;
      }
    }

    setSaving(true);
    try {
      const assignments = tasks.map((task) => ({
        ...pmAssignmentTaskPayload(task),
        ...(task.assignmentId ? { id: task.assignmentId } : {}),
      }));
      const response = editTarget
        ? await api.patch('/api/pm-assignments/target', { assetId, componentId, assignments })
        : await api.post('/api/pm-assignments', { assetId, componentId, assignments });
      if (!response.success) throw new Error(response.error || (editTarget ? 'Failed to update PM schedule' : 'Failed to create PM assignments'));
      toast.success(editTarget ? 'PM schedule updated' : `${tasks.length} PM assignment${tasks.length === 1 ? '' : 's'} created`);
      onOpenChange(false);
      onSaved?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to create PM assignments');
    } finally {
      setSaving(false);
    }
  };

  // Keep the header action footprint constant while the tasks step is mounted.
  // Inserting/removing it changes heading wrapping and the scroll viewport.
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      size="extra-wide"
      desktopMaxWidth="sm:max-w-[94vw] 2xl:max-w-[88rem]"
      title={editTarget ? (step === 'triggers' ? 'Configure PM Triggers' : 'Edit PM Schedule') : 'New PM Assignment'}
      headerAction={step === 'tasks' ? (
        <Button type="button" size="sm" variant="outline"
          className={`h-8 shrink-0 text-xs ${taskToolbarVisible ? 'invisible pointer-events-none' : ''}`}
          data-testid="pm-sticky-add-task"
          aria-label="Add Task from Library"
          aria-hidden={taskToolbarVisible || undefined}
          tabIndex={taskToolbarVisible ? -1 : undefined}
          onClick={() => setTaskPickerOpen(true)}
          disabled={taskToolbarVisible || saving || templateLoading || !assetId || !targetConfirmed}>
          <Plus className="mr-1 h-3.5 w-3.5" />
          <span className="sm:hidden">Add Task</span>
          <span className="hidden sm:inline">Add Task from Library</span>
        </Button>
      ) : null}
      description={step === 'tasks' ? 'Step 1: select the machine, expand its hierarchy and choose the exact registered part before assigning PM tasks.' : 'Step 2: give every assigned task its own trigger and cadence. One part can carry several tasks with different trigger types.'}
      footer={(
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs" data-testid="pm-assignment-footer-total">
            <span className="text-muted-foreground">Total estimated time:</span>{' '}
            <strong>{totalEstimatedLabel}</strong>
            <span className="ml-1 text-muted-foreground">· {tasks.length} task{tasks.length === 1 ? '' : 's'}</span>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            {step === 'tasks' ? (
              <>
                <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => onOpenChange(false)}>Cancel</Button>
                <Button type="button" className="w-full sm:w-auto" onClick={continueToTriggers} disabled={saving || templateLoading || !targetConfirmed || tasks.length === 0}>Continue to Triggers</Button>
              </>
            ) : (
              <>
                <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setStep('tasks')} disabled={saving}>Back to Tasks</Button>
                <Button type="button" className="w-full sm:w-auto" onClick={save} disabled={saving || templateLoading || !targetConfirmed || tasks.length === 0}>
                  {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  {editTarget ? 'Save Trigger Changes' : `Create PM Assignment${tasks.length === 1 ? '' : 's'}`}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    >
      <div className="space-y-4 py-1">
        {replacementAsset&&<div className="rounded-lg border border-amber-300 bg-amber-50/30 dark:bg-amber-950/10 p-3 text-sm"><p className="font-semibold">Replacement for legacy target</p><p>{replacementTitle}</p><p className="mt-1 text-xs text-muted-foreground">Select the engineer-confirmed part, recreate the appropriate tasks and validate their recurrence. Saving does not rewrite or deactivate the original record.</p></div>}
        <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/15 p-2" data-testid="pm-assignment-authoring-steps">
          <button type="button" onClick={() => setStep('tasks')} className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${step === 'tasks' ? 'bg-background shadow-sm' : 'text-muted-foreground hover:bg-background/60'}`}>
            {step === 'triggers' ? <Check className="h-3.5 w-3.5" /> : <span className="flex h-5 w-5 items-center justify-center rounded-full border text-[10px]">1</span>} 1. Tasks
          </button>
          <button type="button" onClick={continueToTriggers} disabled={!targetConfirmed || tasks.length === 0} className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${step === 'triggers' ? 'bg-background shadow-sm' : 'text-muted-foreground hover:bg-background/60'}`}>
            <span className="flex h-5 w-5 items-center justify-center rounded-full border text-[10px]">2</span> 2. Triggers
          </button>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs font-semibold">Asset *</Label>
          <AsyncSearchableSelect
            value={assetId}
            onValueChange={changeAsset}
            fetchOptions={fetchAssets}
            placeholder="Select machine / asset..."
            searchPlaceholder="Search asset name or tag..."
            disabled={Boolean(editTarget)||Boolean(replacementAsset) || step === 'triggers'}
          />
        </div>

        <div>
          <Label className="mb-1.5 block text-xs font-semibold">PM Part *</Label>
          {editTarget ? (
            <div className="rounded-lg border bg-muted/20 px-3 py-2">
              <p className="text-sm font-semibold">{editTarget.targetName}</p>
              <p className="text-xs text-muted-foreground">{editTarget.component ? `${editTarget.component.componentCode || ''} · ${editTarget.asset.name}` : `${editTarget.asset.name} · Legacy machine-level target — review required`}</p>
            </div>
          ) : (
            <PmTargetTreePicker
              asset={asset}
              componentId={componentId}
              technicalPath={technicalPath}
              onChange={(id, path) => {
                if (id !== componentId) setTasks((current) => current.map(clearPmAssignmentConditionBinding));
                setComponentId(id);
                setTechnicalPath(path);
                setTargetConfirmed(true);
              }}
            />
          )}
        </div>

        {step === 'tasks' && <div className="space-y-1.5 rounded-lg border bg-muted/10 p-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <Label className="text-xs font-semibold">Task Template</Label>
              <p className="mt-0.5 text-[10px] text-muted-foreground">Optional. Selecting a template populates/replaces the task rows below; you can still add Task Library tasks afterward.</p>
            </div>
            {templateLoading && <span className="flex items-center gap-1 text-[10px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Loading template tasks…</span>}
          </div>
          <AsyncSearchableSelect
            value={templateId}
            onValueChange={(value) => void loadTemplate(value)}
            fetchOptions={fetchTemplates}
            placeholder="Select Task Template..."
            searchPlaceholder="Search PM templates..."
            disabled={!assetId || templateLoading}
          />
        </div>}

        <PmAssignmentTaskPlanner
          tasks={tasks}
          onChange={setTasks}
          assetId={assetId}
          componentId={componentId}
          targetConfirmed={targetConfirmed}
          disabled={saving || templateLoading}
          stage={step}
          pickerOpen={taskPickerOpen}
          onPickerOpenChange={setTaskPickerOpen}
          onToolbarVisibleChange={reportTaskToolbarVisible}
        />
      </div>
    </ResponsiveDialog>
  );
}
