/** Timestamp-backed timing: missing evidence is null, never a fabricated zero. */
type Stamp = Date | null | undefined;
type Span = [number, number];
export const minutesBetween = (start: Stamp, end: Stamp): number | null => {
  if (!start || !end) return null;
  const n = (end.getTime() - start.getTime()) / 60000;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const unionMinutes = (spans: Span[]) => {
  const sorted = spans.filter(([a,b]) => Number.isFinite(a) && b > a).sort((a,b) => a[0]-b[0]);
  let total=0, end=-Infinity;
  for(const [a,b] of sorted) { total+=Math.max(0,b-Math.max(a,end)); end=Math.max(end,b); }
  return Math.round(total / 60000 * 100) / 100;
};
type History = { toStatus: string; createdAt: Date; notes?: string | null };
type Timer = { userId: string; action: string; startTime: Stamp; endTime: Stamp; timestamp: Date; loggedById: string | null; pauseReason: string | null; duration: number | null; breakMinutes: number };
type Outage = { occurredAt: Date; restoredAt: Stamp; isPlanned: boolean; operationalRepair: boolean; status: string };
type Log = { downtimeStart: Date; downtimeEnd: Stamp; category: string };
type Decision = { createdAt: Date; newValues: string | null };
type Resource = { createdAt: Date; issuedAt: Stamp };
type Skill = { createdAt: Date; reviewedAt: Stamp; status: string };
type Input = {
  requestedAt: Date; approvedAt: Stamp; plannerAssignedAt: Stamp; createdAt: Stamp;
  initiallyAssignedAt: Stamp; actualStart: Stamp; actualEnd: Stamp; status: string | null;
  history: History[]; timers: Timer[]; outages: Outage[]; downtime: Log[];
  materialRequests: Resource[]; toolRequests: Resource[]; skillRequests: Skill[];
};
export function firstPlannerAssignment(audits: Decision[]): Date | null {
  for(const a of [...audits].sort((x,y)=>x.createdAt.getTime()-y.createdAt.getTime())) {
    try { const v=JSON.parse(a.newValues ?? '{}'); if(v.workflowStatus==='assigned_to_planner' && v.assignedPlannerId) return a.createdAt; } catch { /* legacy malformed audit */ }
  }
  return null;
}
export function initialAssignment(audits: Decision[]): Date | null {
  for(const a of audits) {
    try { const v=JSON.parse(a.newValues ?? '{}'); if(v.workOrderId && (v.assignedTo || v.teamLeaderId)) return a.createdAt; } catch { /* legacy malformed audit */ }
  }
  return null;
}
export function calculateRepairLifecycle(input: Input, asOf = new Date()) {
  const h=[...input.history].sort((a,b)=>a.createdAt.getTime()-b.createdAt.getTime());
  const first=(status:string)=>h.find(x=>x.toStatus===status)?.createdAt ?? null;
  const last=(status:string)=>h.filter(x=>x.toStatus===status).at(-1)?.createdAt ?? null;
  const assigned=first('assigned') ?? input.initiallyAssignedAt ?? null;
  const timers=input.timers.filter(t=>['start','resume'].includes(t.action) && !t.loggedById).sort((a,b)=>(a.startTime??a.timestamp).getTime()-(b.startTime??b.timestamp).getTime());
  const started=timers[0] ? timers[0].startTime??timers[0].timestamp : input.actualStart??null;
  const completed=last('completed') ?? input.actualEnd??null;
  const verified=last('verified'), closed=last('closed');
  const active:Span[]=[];
  const pauses:Record<string,Span[]>={break:[],materials:[],tools:[],skills:[],other:[]};
  for (const t of timers) {
    const start=(t.startTime??t.timestamp).getTime();
    const end=t.endTime?.getTime() ?? (input.status==='in_progress'?asOf.getTime():NaN);
    if(end>start) active.push([start,end]);
    if(!t.endTime || !t.pauseReason) continue;
    const next=timers.find(n=>n.userId===t.userId && (n.startTime??n.timestamp).getTime()>=end && n!==t);
    if(!next) continue; // no measured resume; do not infer a pause duration
    const until=(next.startTime??next.timestamp).getTime();
    const reason=t.pauseReason.toLowerCase();
    const kind=/break|lunch/.test(reason)?'break':/part|material/.test(reason)?'materials':/tool/.test(reason)?'tools':/skill|assistance|trade/.test(reason)?'skills':'other';
    pauses[kind].push([end,until]);
  }
  const stateWait:Record<string,Span[]>={parts:[],tools:[],shutdown:[],permit:[],hold:[],handover:[]};
  const stateKeys:Record<string,string>={waiting_parts:'parts',waiting_tools:'tools',waiting_shutdown:'shutdown',waiting_permit:'permit',on_hold:'hold',pending_handover:'handover'};
  for(let i=0;i<h.length;i++) {
    const key=stateKeys[h[i].toStatus];
    if(key && h[i+1]) stateWait[key].push([h[i].createdAt.getTime(),h[i+1].createdAt.getTime()]);
  }
  const outages=input.outages.filter(o=>!o.isPlanned&&!o.operationalRepair&&!['cancelled','merged'].includes(o.status));
  // Explicit physical evidence only. Work order completion is not restoration.
  const physical = [...outages.map(o=>({start:o.occurredAt,end:o.restoredAt})), ...input.downtime.filter(d=>d.category==='unplanned').map(d=>({start:d.downtimeStart,end:d.downtimeEnd}))];
  const breakdown=physical.length?new Date(Math.min(...physical.map(p=>p.start.getTime()))):null;
  const provisional=physical.some(p=>!p.end);
  const restored=physical.length&&!provisional?new Date(Math.max(...physical.map(p=>p.end!.getTime()))):null;
  const downtime=physical.length?unionMinutes(physical.map(p=>[p.start.getTime(),Math.min(p.end?.getTime()??asOf.getTime(),asOf.getTime())])):null;
  const sumElapsed=(rows:Resource[])=>{const known=rows.map(r=>minutesBetween(r.createdAt,r.issuedAt)).filter((v):v is number=>v!==null);return {minutes:known.length?known.reduce((a,b)=>a+b,0):null,samples:known.length};};
  const skill= input.skillRequests.filter(r=>r.status==='approved').map(r=>minutesBetween(r.createdAt,r.reviewedAt)).filter((v):v is number=>v!==null);
  const labor=input.timers.filter(t=>t.endTime&&t.duration!==null&&['start','resume'].includes(t.action));
  return {
    timestamps:{breakdown,requested:input.requestedAt,approved:input.approvedAt??null,plannerAssigned:input.plannerAssignedAt??null,converted:input.createdAt??null,assigned,started,restored,completed,verified,closed},
    reportingDelayMinutes:minutesBetween(breakdown,input.requestedAt),
    approvalMinutes:minutesBetween(input.requestedAt,input.approvedAt),
    plannerAssignmentMinutes:minutesBetween(input.approvedAt,input.plannerAssignedAt),
    conversionMinutes:minutesBetween(input.approvedAt,input.createdAt),
    assignmentMinutes:minutesBetween(input.createdAt,assigned),
    assignmentToStartMinutes:minutesBetween(assigned,started),
    responseMinutes:minutesBetween(input.requestedAt,started),
    executionElapsedMinutes:minutesBetween(started,completed),
    activeRepairMinutes:timers.length?unionMinutes(active):null,
    activeBeforeRestorationMinutes:timers.length && restored ? unionMinutes(active.map(([a,b])=>[a,Math.min(b,restored.getTime())])) : null,
    laborMinutes:labor.length?Math.round(labor.reduce((s,t)=>s+(t.duration??0)*60,0)*100)/100:null,
    breakMinutes:timers.length?unionMinutes(pauses.break):null,
    materialWaitingMinutes:(timers.length || h.length) ? unionMinutes([...stateWait.parts,...pauses.materials]) : null,
    toolWaitingMinutes:(timers.length || h.length) ? unionMinutes([...stateWait.tools,...pauses.tools]) : null,
    skillWaitingMinutes:(timers.length || h.length) ? unionMinutes(pauses.skills) : null,
    otherPauseMinutes:(timers.length || h.length) ? unionMinutes(pauses.other) : null,
    shutdownWaitingMinutes:(timers.length || h.length) ? unionMinutes(stateWait.shutdown) : null,
    permitWaitingMinutes:(timers.length || h.length) ? unionMinutes(stateWait.permit) : null,
    holdMinutes:(timers.length || h.length) ? unionMinutes(stateWait.hold) : null,
    handoverMinutes:(timers.length || h.length) ? unionMinutes(stateWait.handover) : null,
    materialRequestLead:sumElapsed(input.materialRequests),
    toolRequestLead:sumElapsed(input.toolRequests),
    skillApprovalLead:{minutes:skill.length?skill.reduce((a,b)=>a+b,0):null,samples:skill.length},
    engineeringDowntimeMinutes:downtime, downtimeProvisional:provisional,
    restorationToCompletionMinutes:minutesBetween(restored,completed),
    verificationMinutes:minutesBetween(completed,verified),
    closureMinutes:minutesBetween(verified,closed),
    turnaroundMinutes:minutesBetween(input.requestedAt,closed),
    // Repeated transitions stay visible instead of being overwritten.
    statusEvents:h,
  };
}
