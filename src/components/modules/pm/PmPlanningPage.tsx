'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, ClipboardList, Clock, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import {
  groupPmAssignmentAssets,
  groupPmAssignmentTargets,
  pmAssignmentFrequencyType,
  type PmAssignmentTargetGroup,
  type PmAssignmentTargetListRecord,
} from '@/lib/pm-assignment-target-list';
import { useAuthStore } from '@/stores/authStore';
import { useNavigationStore } from '@/stores/navigationStore';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ResponsiveDialog } from '@/components/shared/ResponsiveDialog';
import { PmAssignmentFormDialog } from '@/components/modules/pm/PmAssignmentFormDialog';
import { PmAssignmentTargetDetailDialog } from '@/components/modules/pm/PmAssignmentTargetDetailDialog';
import { PmAssignmentTargetList } from '@/components/modules/pm/PmAssignmentTargetList';
import { PmMachineRollupPanel } from '@/components/modules/pm/PmMachineRollupPanel';
import { PmPortfolioCompliancePanel } from '@/components/modules/pm/PmPortfolioCompliancePanel';
import { PmEnterpriseForwardPlan } from '@/components/modules/pm/PmEnterpriseForwardPlan';
import { PmSchedulingConflictsPanel } from '@/components/modules/pm/PmSchedulingConflictsPanel';
import { PmInspectionWorksheetPanel } from '@/components/modules/pm/PmInspectionWorksheetPanel';

function taskOverdue(row: PmAssignmentTargetListRecord, now: Date) {
  if (pmAssignmentFrequencyType(row) === 'meter') return row.nextDueReading != null && row.assetMeter ? Number(row.assetMeter.currentValue) >= Number(row.nextDueReading) : false;
  if (pmAssignmentFrequencyType(row) !== 'time_day') return false;
  return row.nextDueDate ? new Date(row.nextDueDate).getTime() < now.getTime() : false;
}
function taskDueSoon(row: PmAssignmentTargetListRecord, now: Date) {
  if (pmAssignmentFrequencyType(row) !== 'time_day' || !row.nextDueDate) return false;
  const due = new Date(row.nextDueDate).getTime();
  return due >= now.getTime() && due <= now.getTime() + 7 * 86400000;
}

type LegacyTargetReviewRow={id:string;kind:'schedule'|'assignment';assetId:string;assetName:string;assetTag:string;targetName:string|null;targetCode:string|null;targetType:string|null;title:string;reason:string};

export function PmPlanningPage({ view = 'overview' }: { view?: 'overview' | 'planning' | 'compliance' }) {
  const [assignments, setAssignments] = useState<PmAssignmentTargetListRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<PmAssignmentTargetGroup | null>(null);
  const [triggerTarget, setTriggerTarget] = useState<PmAssignmentTargetGroup | null>(null);
  const [viewTarget, setViewTarget] = useState<PmAssignmentTargetGroup | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PmAssignmentTargetGroup | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [automationStatus, setAutomationStatus] = useState<any>(null);
  const [replacement,setReplacement]=useState<LegacyTargetReviewRow|null>(null);
  const [retireTarget,setRetireTarget]=useState<LegacyTargetReviewRow|null>(null);
  const [retireConfirmed,setRetireConfirmed]=useState(false),[retiring,setRetiring]=useState(false);
  const replacementAsset=useMemo(()=>replacement?{id:replacement.assetId,name:replacement.assetName,assetTag:replacement.assetTag}:null,[replacement]);
  const {navigate}=useNavigationStore();
  const [workOrderPage,setWorkOrderPage]=useState(1);
  const [targetReview,setTargetReview]=useState<any>(null),[reviewPage,setReviewPage]=useState(1),[reviewError,setReviewError]=useState(''),[reviewRefresh,setReviewRefresh]=useState(0),[reviewOpen,setReviewOpen]=useState(false);
  useEffect(()=>{let stopped=false;setReviewError('');setTargetReview(null);api.get<any>('/api/pm-schedules/target-readiness?page='+reviewPage+'&workOrderPage='+workOrderPage).then(r=>{if(stopped)return;if(r.success)setTargetReview(r.data);else setReviewError(r.error||'Could not load target review');}).catch(()=>{if(!stopped)setReviewError('Could not load target review');});return()=>{stopped=true;};},[reviewPage,workOrderPage,reviewRefresh]);
  const { hasPermission, isAdmin } = useAuthStore();
  const canCreate = hasPermission('pm_schedules.create') || hasPermission('work_orders.create') || isAdmin();
  const canEdit = hasPermission('pm_schedules.update') || hasPermission('work_orders.update') || isAdmin();
  const canDelete = hasPermission('pm_schedules.delete') || hasPermission('work_orders.delete') || isAdmin();

  const fetchAssignments = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get('/api/pm-assignments?isActive=true');
      if (!response.success) throw new Error(response.error || 'Failed to load PM schedules');
      setAssignments(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load PM schedules');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void fetchAssignments(); }, [fetchAssignments]);
  useEffect(() => { api.get('/api/pm-automation/status').then((response) => { if (response.success) setAutomationStatus(response.data); }).catch(() => {}); }, []);

  const groups = useMemo(() => groupPmAssignmentTargets(assignments), [assignments]);
  const machines = useMemo(() => groupPmAssignmentAssets(groups), [groups]);
  const now = new Date();
  const overdueTargets = groups.filter((group) => group.assignments.some((row) => taskOverdue(row, now))).length;
  const dueSoonTargets = groups.filter((group) => group.assignments.some((row) => taskDueSoon(row, now))).length;

  const deleteSchedule = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const query = new URLSearchParams({ assetId: deleteTarget.assetId });
      if (deleteTarget.componentId) query.set('componentId', deleteTarget.componentId);
      const response = await api.delete(`/api/pm-assignments/target?${query.toString()}`);
      if (!response.success) throw new Error(response.error || 'Failed to delete PM schedule');
      toast.success(`PM schedule for ${deleteTarget.targetName} deleted`);
      setDeleteTarget(null);
      await fetchAssignments();setReviewRefresh(n=>n+1);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Failed to delete PM schedule'); }
    finally { setDeleting(false); }
  };

  const retireLegacy=async()=>{
    if(!retireTarget||!retireConfirmed||retiring)return;
    setRetiring(true);
    try{const path=retireTarget.kind==='schedule'?'/api/pm-schedules/':'/api/pm-assignments/';const response=await api.delete(path+encodeURIComponent(retireTarget.id));if(!response.success)throw new Error(response.error||'Could not retire legacy target');toast.success('Legacy target deactivated; historical records retained');setRetireTarget(null);setRetireConfirmed(false);setReviewPage(1);setReviewRefresh(n=>n+1);await fetchAssignments();}catch(error){toast.error(error instanceof Error?error.message:'Could not retire legacy target');}finally{setRetiring(false);}
  };
  const closeAssignmentDialog = () => {
    setReplacement(null);
    setAssignmentOpen(false);
    setEditTarget(null);
    setTriggerTarget(null);
  };

  return <div className="page-content space-y-4">
    {view === 'overview' && <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Preventive Maintenance</p>
          <h1 className="text-2xl font-bold tracking-tight">PM Schedules</h1>
          <p className="mt-1 text-sm text-muted-foreground">Manage part-level preventive maintenance assignments and due cycles. Assets provide machine and location context only. Detailed inspections, Action Lists and planning reports now have their own pages.</p>
          {automationStatus && <div className="mt-2 flex items-center gap-2 text-xs"><span className="text-muted-foreground">PM Automation</span><Badge variant="outline">{automationStatus.health === 'healthy' ? 'Healthy' : automationStatus.health || 'Unknown'}</Badge></div>}
        </div>
        {canCreate && <Button size="sm" onClick={() => { setEditTarget(null); setTriggerTarget(null); setAssignmentOpen(true); }}><Plus className="mr-1.5 h-4 w-4"/>Add PM Schedule</Button>}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Machines" value={machines.length} icon={ClipboardList}/>
        <Stat label="Scheduled Part-Tasks" value={assignments.length} icon={Activity}/>
        <Stat label="Due Soon" value={dueSoonTargets} icon={Clock}/>
        <Stat label="Overdue" value={overdueTargets} icon={AlertTriangle}/>
      </div>
      <p className="text-sm text-muted-foreground">Use the filters below to find schedules by machine, part or task. Open <strong>Inspection Readings</strong> to review measurements, or <strong>Machine Planning</strong> to group tasks for the same part.</p>
      {reviewError?<div role="alert" className="rounded border p-3 text-sm">{reviewError} <Button variant="link" size="sm" onClick={()=>setReviewRefresh(n=>n+1)}>Retry</Button></div>:targetReview?.total>0?<div className="rounded-xl border border-amber-300 bg-amber-50/30 dark:bg-amber-950/10 p-3 space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold text-sm">Part-target review required</p><p className="text-xs text-muted-foreground">{targetReview.schedules} legacy schedules and {targetReview.assignments} direct PM assignments cannot generate new work orders until reviewed.</p></div><Button size="sm" variant="outline" onClick={()=>setReviewOpen(v=>!v)}>{reviewOpen?'Hide review':'Review targets'}</Button></div>{reviewOpen&&<><p className="text-xs text-muted-foreground">Confirm the actual part with the engineer, recreate the necessary PM tasks with their original validated recurrence, then retire the obsolete target through the authorized workflow. Historical work orders are not retargeted. No existing records have been changed automatically.</p><div className="overflow-auto max-h-80"><table className="w-full text-sm"><thead><tr className="text-left border-b"><th className="p-2">Machine / asset</th><th className="p-2">Existing target</th><th className="p-2">Schedule / task</th><th className="p-2">Review reason</th><th className="p-2">Action</th></tr></thead><tbody>{targetReview.rows.map((r:LegacyTargetReviewRow)=><tr key={r.kind+':'+r.id} className="border-b align-top"><td className="p-2">{r.assetName}<div className="text-xs text-muted-foreground">{r.assetTag}</div></td><td className="p-2">{r.targetName||'Whole machine'}<div className="text-xs text-muted-foreground">{r.targetCode||''} {r.targetType||''}</div></td><td className="p-2">{r.title}<div className="text-xs capitalize text-muted-foreground">{r.kind}</div></td><td className="p-2">{r.reason}</td><td className="p-2"><div className="flex flex-wrap gap-1">{canCreate&&<Button size="sm" variant="outline" onClick={()=>{setReplacement(r);setEditTarget(null);setTriggerTarget(null);setAssignmentOpen(true);}}>Create part assignment</Button>}{(r.kind==='schedule'?canDelete:canEdit)&&<Button size="sm" variant="ghost" onClick={()=>{setRetireConfirmed(false);setRetireTarget(r);}}>Retire legacy</Button>}</div></td></tr>)}</tbody></table></div><div className="flex justify-end items-center gap-2"><Button size="sm" variant="outline" disabled={reviewPage<=1} onClick={()=>setReviewPage(n=>n-1)}>Previous</Button><span className="text-xs">Page {reviewPage}</span><Button size="sm" variant="outline" disabled={reviewPage*25>=targetReview.total} onClick={()=>setReviewPage(n=>n+1)}>Next</Button></div></>}</div>:targetReview&&<p className="text-xs text-muted-foreground">All active PM targets in this scope are registered parts.</p>}
      {targetReview?.workOrderReview&&<section className="rounded-xl border bg-card p-3 space-y-3">
        <div><h2 className="font-semibold">Legacy PM work orders</h2><p className="text-xs text-muted-foreground">{targetReview.workOrderReview.total} open orders require target review; {targetReview.workOrderReview.startBlocked} must not start before a valid part is established.</p></div>
        <p className="text-xs text-muted-foreground">For orders not started, have the engineer verify the part and use the authorized cancellation and replacement workflow. For work already started, preserve execution evidence and review with the assigned supervisor. Do not retarget issued work orders.</p>
        {targetReview.workOrderReview.total===0?<p className="text-sm">No open legacy PM work orders in this scope.</p>:<>
          <div className="overflow-auto max-h-80"><table className="w-full text-sm"><thead><tr className="border-b text-left"><th className="p-2">Work order</th><th className="p-2">Machine</th><th className="p-2">Status</th><th className="p-2">Review reason</th><th className="p-2">Action</th></tr></thead><tbody>{targetReview.workOrderReview.rows.map((r:{id:string;woNumber:string;title:string;status:string;assetName:string;assetTag:string|null;startBlocked:boolean;reason:string})=><tr key={r.id} className="border-b align-top"><td className="p-2"><div className="font-mono text-xs">{r.woNumber}</div>{r.title}</td><td className="p-2">{r.assetName}<div className="text-xs text-muted-foreground">{r.assetTag}</div></td><td className="p-2">{r.status.replaceAll('_',' ')}<div className="text-xs">{r.startBlocked?'Start blocked':'Execution review'}</div></td><td className="p-2">{r.reason}</td><td className="p-2"><Button variant="outline" size="sm" onClick={()=>navigate('wo-detail',{id:r.id})}>Open work order</Button></td></tr>)}</tbody></table></div>
          <div className="flex items-center justify-end gap-2"><Button size="sm" variant="outline" disabled={workOrderPage<=1} onClick={()=>setWorkOrderPage(n=>n-1)}>Previous</Button><span className="text-xs">Page {workOrderPage}</span><Button size="sm" variant="outline" disabled={workOrderPage*25>=targetReview.workOrderReview.total} onClick={()=>setWorkOrderPage(n=>n+1)}>Next</Button></div>
        </>}
      </section>}
      <PmAssignmentTargetList groups={groups} loading={loading} canEdit={canEdit} canDelete={canDelete} onView={setViewTarget} onEdit={(group) => { setTriggerTarget(null); setEditTarget(group); }} onConfigureTriggers={(group) => { setEditTarget(null); setTriggerTarget(group); }} onDelete={setDeleteTarget}/>
    </>}
    {view === 'planning' && <>
      <div><p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">PM Planning</p><h1 className="text-2xl font-bold tracking-tight">Forward Planning & Conflicts</h1><p className="mt-1 text-sm text-muted-foreground">See upcoming maintenance across machines, review workload and resolve scheduling conflicts before creating work orders.</p></div>
      <PmEnterpriseForwardPlan />
      <PmSchedulingConflictsPanel />
    </>}
    {view === 'compliance' && <>
      <div><p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">PM Performance</p><h1 className="text-2xl font-bold tracking-tight">Maintenance Compliance</h1><p className="mt-1 text-sm text-muted-foreground">Compare completed, due and overdue maintenance across plants, departments and machines. Review exceptions here without crowding the schedule list.</p></div>
      <PmPortfolioCompliancePanel />
    </>}

    <PmAssignmentFormDialog
      open={assignmentOpen || Boolean(editTarget) || Boolean(triggerTarget)}
      editTarget={triggerTarget || editTarget}
      initialStep={triggerTarget ? 'triggers' : 'tasks'}
      replacementAsset={replacementAsset}
      replacementTitle={replacement?.title}
      onOpenChange={(open) => { if (!open) closeAssignmentDialog(); }}
      onSaved={() => { closeAssignmentDialog(); void fetchAssignments();setReviewRefresh(n=>n+1); }}
    />
    <ResponsiveDialog open={Boolean(retireTarget)} onOpenChange={open=>{if(!open&&!retiring){setRetireTarget(null);setRetireConfirmed(false);}}} title="Retire legacy PM target" description="Deactivate only the selected obsolete schedule or task. This does not delete work orders, task executions or inspection history." footer={<div className="flex gap-2 justify-end"><Button variant="outline" disabled={retiring} onClick={()=>{setRetireTarget(null);setRetireConfirmed(false);}}>Cancel</Button><Button variant="destructive" disabled={!retireConfirmed||retiring} onClick={()=>void retireLegacy()}>{retiring?'Retiring…':'Retire legacy target'}</Button></div>}>
      {retireTarget&&<div className="space-y-3"><p className="text-sm"><strong>{retireTarget.title}</strong> · {retireTarget.assetName} · {retireTarget.targetName||'Whole machine'}</p><label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={retireConfirmed} onChange={e=>setRetireConfirmed(e.target.checked)}/>I have reviewed the engineer-confirmed replacement part and its maintenance tasks, or confirmed this legacy maintenance task is obsolete. I understand that retirement is not evidence of completed maintenance.</label></div>}
    </ResponsiveDialog>
    <PmAssignmentTargetDetailDialog open={Boolean(viewTarget)} group={viewTarget} onOpenChange={(open) => { if (!open) setViewTarget(null); }}/>
    <ResponsiveDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !deleting) setDeleteTarget(null); }} title="Delete PM Schedule" description="This deactivates every active PM task on the selected part. Historical records remain available for audit." footer={<div className="flex w-full justify-end gap-2"><Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</Button><Button variant="destructive" onClick={() => void deleteSchedule()} disabled={deleting}>{deleting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin"/> : <Trash2 className="mr-1.5 h-4 w-4"/>}Delete</Button></div>}>
      {deleteTarget && <p className="text-sm">Delete the PM schedule for <strong>{deleteTarget.targetName}</strong> on <strong>{deleteTarget.asset.name}</strong>? This will deactivate {deleteTarget.taskCount} task{deleteTarget.taskCount === 1 ? '' : 's'}.</p>}
    </ResponsiveDialog>
  </div>;
}

function Stat({ label, value, icon: Icon }: { label: string; value: number; icon: React.ComponentType<{ className?: string }> }) {
  return <div className="flex items-center gap-3 rounded-xl border bg-card p-3"><div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted"><Icon className="h-4 w-4"/></div><div><p className="text-lg font-bold">{value}</p><p className="text-[11px] text-muted-foreground">{label}</p></div></div>;
}
