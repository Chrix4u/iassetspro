'use client';

import { showConfirm, showPrompt } from '@/components/shared/AppDialogProvider';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { AsyncSearchableSelect, type SearchableOption } from '@/components/ui/searchable-select';
import { Badge } from '@/components/ui/badge';
import { formatProductionPeriodLabel } from '@/lib/production-period-display';
import { productionCsvCell as csvValue, reportedProductionValue } from '@/lib/production-survey-csv';
import { getWorkbookBenchmark } from '@/lib/production-survey-workbook-benchmarks';
import { ClipboardCheck, Factory, Gauge, Plus, RefreshCw, Download } from 'lucide-react';

type Shift = {id:string;code:string;name:string;startsAt:string|null;endsAt:string|null};
type Meter = {id:string;name:string;unit:string;currentValue:number};
type CrewMember = {id:string;userId:string;isLeader:boolean;user:{id:string;fullName:string;staffId:string|null}};
type Worker = {id:string;fullName:string;username:string;staffId:string|null};
type MachineProduct = {id:string;code:string;name:string;unit:string};
type Setup = {asset:{id:string;name:string;assetTag:string;plantId:string};shifts:Shift[];meters:Meter[];runtimeMeters:Meter[]};
type ShiftPlan = {id:string;assetId:string;shiftTemplateId:string;productionDate:string;plannedShiftsPerDay:number;startsAt:string|null;endsAt:string|null;
 shiftHours:number;availableMinutes:number;plannedBreakMinutes:number;productCode:string|null;crew:CrewMember[];
 targetQuantity:number;unit:string;standardUtilizationPct:number|null;standardSpeed:number|null};
type Row = {
 id:string;assetId:string;shiftTemplateId:string;productionDate:string;outputQuantity:number;defectiveQuantity:number;startDelayMinutes:number;productCode:string|null;unit:string;targetQuantity:number|null;notes:string|null;
 availableMinutes:number;breakMinutes:number;repairMinutes:number;inputDeliveryMinutes:number;
 changeoverMinutes:number;startupCleaningMinutes:number;otherMinutes:number;preventiveMinutes:number;
 status:string;reviewNote:string|null;meterReadingId:string|null;assetMeterId:string|null;
 runtimeMeterId:string|null;runtimeCounterHours:number|null;runtimeEvidence:string|null;runtimeMeterReadingId:string|null;
 recordedById:string;asset:{name:string;assetTag:string};shift:{name:string};
 recordedBy:{fullName:string};reviewedBy:{fullName:string}|null;
};
type PmThreshold = {
 id:string; source:'task'|'schedule'; description:string; scheduleTitle:string|null;
 meterId:string|null; meterName:string; unit:string; readingSource?:'component_operating_hours';
 autoGenerateWO:boolean; state:'due'|'approaching'|'upcoming'|'awaiting_reading';
 currentValue:number|null; nextDueReading:number; remaining:number|null; progressPercent:number|null;
};
type PmProgress = {meters:Array<{id:string;name:string;unit:string;currentValue:number}>;thresholds:PmThreshold[]};
type ReportRow = {
 period:string;assetId:string;machine:string;assetTag:string;unit:string;shifts:number;
 output:number;goodOutput:number;defects:number;defectRatePct:number|null;startDelayMinutes:number;productCodes:string[];
 target:number;cumulativeProduction:number;workbookCumulativeProduction:number;approvedOutputReported:boolean;
 plannedShifts:number;unapprovedOrMissingShifts:number;availableMinutes:number;downtimeMinutes:number;productiveMinutes:number;
 repairMinutes:number;preventiveMinutes:number;breakMinutes:number;meterLinkedOutput:number;
 utilizationPct:number|null;standardUtilizationPct:number|null;speedPerMinute:number|null;standardSpeedPerMinute:number|null;
 productivityPerMinute:number|null;engineeringEfficiencyPct:number|null;targetAchievementPct:number|null;
 shiftNames:string[];
};
const today=()=>new Date().toISOString().slice(0,10);
const sixDaysAgo=()=>new Date(Date.now()-6*86400000).toISOString().slice(0,10);
const freshForm=()=>({
 productionDate:today(),shiftTemplateId:'',assetMeterId:'none',runtimeMeterId:'none',
 runtimeCounterHours:'',runtimeEvidence:'',unit:'',outputQuantity:'',defectiveQuantity:'0',startDelayMinutes:'0',
 targetQuantity:'',availableMinutes:'480',breakMinutes:'0',repairMinutes:'0',
 inputDeliveryMinutes:'0',changeoverMinutes:'0',startupCleaningMinutes:'0',
 otherMinutes:'0',preventiveMinutes:'0',notes:'',
});
const stoppageFields=[
 ['breakMinutes','Breaks'],['repairMinutes','Repair / maintenance'],
 ['inputDeliveryMinutes','Input / delivery problems'],['changeoverMinutes','Changeover'],
 ['startupCleaningMinutes','Start-up / cleaning'],['otherMinutes','Other stoppages'],
 ['preventiveMinutes','Preventive maintenance'],
] as const;
const dayLabel=formatProductionPeriodLabel;
const amount=(number:number)=>number.toLocaleString('en-GH',{maximumFractionDigits:2});
const pct=(number:number|null)=>number==null?'—':number.toFixed(1)+'%';

export default function ProductionSurveyPage(){
 const {hasPermission,isAdmin}=useAuthStore();
 const canEnter=isAdmin()||hasPermission('production_surveys.create');
 const canManage=isAdmin()||hasPermission('production_surveys.manage');
 const canPlan=isAdmin()||hasPermission('production_surveys.plan');
 const [assetId,setAssetId]=useState('');
 const [setup,setSetup]=useState<Setup|null>(null);
 const [form,setForm]=useState(freshForm);
 const [plans,setPlans]=useState<ShiftPlan[]>([]);
 const [workers,setWorkers]=useState<Worker[]>([]);
 const [products,setProducts]=useState<MachineProduct[]>([]);
 const [crewUserIds,setCrewUserIds]=useState<string[]>([]);
 const [leaderUserId,setLeaderUserId]=useState('');
 const [planThrough,setPlanThrough]=useState(today);
 const [newProduct,setNewProduct]=useState({code:'',name:'',unit:'yards'});
 const [savingProduct,setSavingProduct]=useState(false);
 const [shiftStartsAt,setShiftStartsAt]=useState('');
 const [shiftEndsAt,setShiftEndsAt]=useState('');
 const [plansLoading,setPlansLoading]=useState(false);
 const [planError,setPlanError]=useState<string|null>(null);
 const [planning,setPlanning]=useState(false);
 const [planDraft,setPlanDraft]=useState({plannedShiftsPerDay:'3',shiftHours:'8',availableMinutes:'480',plannedBreakMinutes:'0',productCode:'',startsAt:'',endsAt:'',
   targetQuantity:'',unit:'yards',standardUtilizationPct:'',standardSpeed:''});
 const [from,setFrom]=useState(sixDaysAgo);
 const [to,setTo]=useState(today);
 const [period,setPeriod]=useState<'day'|'week'|'month'|'quarter'|'year'>('day');
 const [rows,setRows]=useState<Row[]>([]);
 const [reports,setReports]=useState<ReportRow[]>([]);
 const [reportError,setReportError]=useState<string|null>(null);
 const [loading,setLoading]=useState(false);
 const [saving,setSaving]=useState(false);
 const [editingId,setEditingId]=useState<string|null>(null);
 const [reviewing,setReviewing]=useState<string|null>(null);
 const [shiftName,setShiftName]=useState('');
 const [shiftCode,setShiftCode]=useState('');
 const [configuring,setConfiguring]=useState(false);
 const [pmProgress,setPmProgress]=useState<PmProgress|null>(null);
 const [pmProgressError,setPmProgressError]=useState<string|null>(null);
 const [pmProgressLoading,setPmProgressLoading]=useState(false);
 const [meterChoiceTouched,setMeterChoiceTouched]=useState(false);
 const planRequestRef=useRef(0);
 const setupRequestRef=useRef(0);
 const pmProgressRequestRef=useRef(0);
 const refreshRequestRef=useRef(0);

 const searchMachines=useCallback(async(search:string):Promise<SearchableOption[]>=>{
   const res=await api.get<Array<{id:string;name:string;assetTag:string}>>('/api/assets?limit=100&search='+encodeURIComponent(search));
   return res.success&&Array.isArray(res.data)?
     res.data.map(x=>({value:x.id,label:x.name+' ['+x.assetTag+']'})):[];
 },[]);
 const refresh=useCallback(async()=>{
   const requestId=++refreshRequestRef.current;
   setLoading(true);
   setRows([]);
   setReports([]);
   setReportError(null);
   try{
     const query=new URLSearchParams({from,to,group:period});
     if(assetId)query.set('assetId',assetId);
     const recordParams=new URLSearchParams({from,to,limit:'100'});
     if(assetId)recordParams.set('assetId',assetId);
     const [records,report]=await Promise.all([
       api.get<Row[]>('/api/production-surveys?'+recordParams),
       api.get<ReportRow[]>('/api/production-surveys/report?'+query),
     ]);
     if(requestId!==refreshRequestRef.current)return;
     if(!records.success||!report.success)throw new Error(records.error||report.error||'Unable to load the production survey');
     setRows(Array.isArray(records.data)?records.data:[]);
     setReports(Array.isArray(report.data)?report.data:[]);
   }catch(error){if(requestId===refreshRequestRef.current){
     const message=error instanceof Error?error.message:'Unable to load production survey';
     setReportError(message);toast.error(message);
   }}
   finally{if(requestId===refreshRequestRef.current)setLoading(false);}
 },[assetId,from,to,period]);
 useEffect(()=>{void refresh();},[refresh]);
 const loadSetup=useCallback(async()=>{
   const requestId=++setupRequestRef.current;
   if(!assetId){setSetup(null);return;}
   setSetup(previous=>previous?.asset.id===assetId?previous:null);
   const res=await api.get<Setup>('/api/production-surveys/setup?assetId='+encodeURIComponent(assetId)+'&date='+encodeURIComponent(form.productionDate));
   if(requestId!==setupRequestRef.current)return;
   if(res.success&&res.data&&res.data.asset.id===assetId)setSetup(res.data);
   else{setSetup(null);toast.error(res.error||'Unable to load machine shift and meters');}
 },[assetId,form.productionDate]);
 useEffect(()=>{void loadSetup();if(!editingId)setForm(f=>({...f,shiftTemplateId:'',assetMeterId:'none',runtimeMeterId:'none',runtimeCounterHours:'',runtimeEvidence:'',unit:''}));},[loadSetup,editingId]);
 // Workers are available only to planners, and product designs are attached to the machine.
 useEffect(()=>{
   let cancelled=false;
   if(!setup||setup.asset.id!==assetId){setWorkers([]);setProducts([]);return;}
   const plantId=setup.asset.plantId;
   const machineId=setup.asset.id;
   if(canPlan)void api.get<Worker[]>('/api/production-surveys/crew?plantId='+encodeURIComponent(plantId))
     .then(res=>{if(!cancelled){if(res.success)setWorkers(res.data||[]);else toast.error(res.error||'Cannot load shift workers');}});
   void api.get<MachineProduct[]>('/api/production-surveys/products?assetId='+encodeURIComponent(machineId))
     .then(res=>{if(!cancelled){if(res.success)setProducts(res.data||[]);else toast.error(res.error||'Cannot load machine designs');}});
   return()=>{cancelled=true;};
 },[assetId,setup?.asset.id,setup?.asset.plantId,canPlan]);
 useEffect(()=>setPlanThrough(form.productionDate),[form.productionDate]);
 // Help operators avoid accidentally leaving a single production-output meter unlinked.
 // They can still explicitly choose "Reporting only" for non-PM production figures.
 useEffect(()=>{
   if(setup?.meters.length===1&&!editingId&&!meterChoiceTouched){
     const only=setup.meters[0];
     setForm(current=>current.assetMeterId==='none'
       ? {...current,assetMeterId:only.id,unit:only.unit}:current);
   }
 },[setup,editingId,meterChoiceTouched]);
 const loadPmProgress=useCallback(async()=>{
   const requestId=++pmProgressRequestRef.current;
   if(!assetId){setPmProgress(null);setPmProgressError(null);setPmProgressLoading(false);return;}
   setPmProgress(null);setPmProgressError(null);setPmProgressLoading(true);
   try{
     const response=await api.get<PmProgress>('/api/production-surveys/pm-progress?assetId='+encodeURIComponent(assetId));
     if(requestId!==pmProgressRequestRef.current)return;
     if(!response.success||!response.data)throw new Error(response.error||'Could not load PM usage progress');
     setPmProgress(response.data);setPmProgressError(null);
   }catch(error){
     if(requestId!==pmProgressRequestRef.current)return;
     setPmProgress(null);
     setPmProgressError(error instanceof Error?error.message:'Could not load PM usage progress');
   }finally{if(requestId===pmProgressRequestRef.current)setPmProgressLoading(false);}
 },[assetId]);
 useEffect(()=>{void loadPmProgress();},[loadPmProgress]);
 const loadPlans=useCallback(async()=>{
   const requestId=++planRequestRef.current;
   setPlans([]);setPlanError(null);
   if(!assetId){setPlansLoading(false);return;}
   setPlansLoading(true);
   try{
     const q=new URLSearchParams({assetId,date:form.productionDate});
     const response=await api.get<ShiftPlan[]>('/api/production-surveys/plans?'+q);
     if(requestId!==planRequestRef.current)return;
     if(!response.success||!Array.isArray(response.data))throw new Error(response.error||'Could not load planner settings');
     setPlans(response.data);
   }catch(error){
     if(requestId===planRequestRef.current)setPlanError(error instanceof Error?error.message:'Could not load planner settings');
   }finally{if(requestId===planRequestRef.current)setPlansLoading(false);}
 },[assetId,form.productionDate]);
 useEffect(()=>{void loadPlans();},[loadPlans]);
 const activePlan=plans.find(x=>x.shiftTemplateId===form.shiftTemplateId);
 const workbookBenchmark=setup?.asset.assetTag?getWorkbookBenchmark(setup.asset.assetTag):null;
 useEffect(()=>{
   setPlanDraft(activePlan?{
     plannedShiftsPerDay:String(activePlan.plannedShiftsPerDay),shiftHours:String(activePlan.shiftHours),
     availableMinutes:String(activePlan.availableMinutes),plannedBreakMinutes:String(activePlan.plannedBreakMinutes),productCode:activePlan.productCode||'',
     startsAt:activePlan.startsAt||'',endsAt:activePlan.endsAt||'',targetQuantity:String(activePlan.targetQuantity),
     unit:activePlan.unit,standardUtilizationPct:activePlan.standardUtilizationPct==null?'':String(activePlan.standardUtilizationPct),
     standardSpeed:activePlan.standardSpeed==null?'':String(activePlan.standardSpeed),
   }:{plannedShiftsPerDay:'3',shiftHours:'8',availableMinutes:'480',plannedBreakMinutes:'0',productCode:'',startsAt:setup?.shifts.find(x=>x.id===form.shiftTemplateId)?.startsAt||'',
     endsAt:setup?.shifts.find(x=>x.id===form.shiftTemplateId)?.endsAt||'',targetQuantity:'',unit:'yards',
     standardUtilizationPct:workbookBenchmark?String(workbookBenchmark.utilizationPct):'',
     standardSpeed:workbookBenchmark?String(workbookBenchmark.speedYardsPerMinute):''});
   setCrewUserIds(activePlan?.crew.map(member=>member.userId)||[]);
   setLeaderUserId(activePlan?.crew.find(member=>member.isLeader)?.userId||'');
   if(!editingId)setForm(previous=>({...previous,
     targetQuantity:activePlan?String(activePlan.targetQuantity):'',
     availableMinutes:activePlan?String(activePlan.availableMinutes):'0',
     unit:activePlan?.unit||''}));
 },[activePlan,editingId,workbookBenchmark?.utilizationPct,workbookBenchmark?.speedYardsPerMinute,form.shiftTemplateId,setup?.shifts]);
 const savePlan=async()=>{
   if(!canPlan||!setup||setup.asset.id!==assetId||!form.shiftTemplateId||!form.productionDate)return;
   setPlanning(true);
   try{
     const payload={assetId,productionDate:form.productionDate,fromDate:form.productionDate,toDate:planThrough,
       shiftTemplateId:form.shiftTemplateId,crewUserIds,leaderUserId,...planDraft};
     const response=await api.post('/api/production-surveys/plans',payload);
     if(!response.success)throw new Error(response.error||'Failed to save shift plan');
     toast.success('Shift schedule, targets and crew assignments saved');
     await loadPlans();
   }catch(error){toast.error(error instanceof Error?error.message:'Failed to save shift plan');}
   finally{setPlanning(false);}
 };
 const saveProduct=async()=>{
   if(!canPlan||!assetId||!setup||setup.asset.id!==assetId)return;
   setSavingProduct(true);
   try{
     const res=await api.post<MachineProduct>('/api/production-surveys/products',{assetId,...newProduct});
     if(!res.success||!res.data)throw new Error(res.error||'Failed to register design code');
     const entry=res.data;
     setProducts(prev=>[...prev.filter(x=>x.id!==entry.id),entry].sort((a,b)=>a.code.localeCompare(b.code)));
     setPlanDraft(prev=>({...prev,productCode:entry.code,unit:entry.unit}));
     setNewProduct({code:'',name:'',unit:entry.unit});
     toast.success('Machine design code registered');
   }catch(error){toast.error(error instanceof Error?error.message:'Could not create design code');}
   finally{setSavingProduct(false);}
 };
 const selectedMeter=setup?.meters.find(x=>x.id===form.assetMeterId);
 const planUnit=plans[0]?.unit;
 const plansUseSameUnit=plans.every(p=>p.unit===planUnit);
 const dailyConfiguredTarget=plansUseSameUnit?plans.reduce((total,p)=>total+p.targetQuantity,0):null;
 const plannedShiftCountsMatch=plans.every(p=>p.plannedShiftsPerDay===plans[0]?.plannedShiftsPerDay);
 const chosenUnit=activePlan?.unit||selectedMeter?.unit||form.unit;
 // Live preview must use the immutable planner plan, not a stale form default after submission.
 const available=activePlan?.availableMinutes??0;
 const stopped=stoppageFields.reduce((n,[key])=>n+(Number(form[key])||0),0);
 const productive=available-stopped;
 const preparedReport=useMemo(()=>reports.reduce((sum,row)=>({
    output:sum.output+row.output,good:sum.good+row.goodOutput,defects:sum.defects+row.defects,shifts:sum.shifts+row.shifts,
    stoppage:sum.stoppage+row.downtimeMinutes,linked:sum.linked+row.meterLinkedOutput,
   }),{output:0,good:0,defects:0,shifts:0,stoppage:0,linked:0}),[reports]);
 const reportSingleUnit=reports.length>0&&reports.every(x=>x.unit===reports[0].unit);
 const reportUnit=reportSingleUnit?reports[0].unit:'';
 const approvedReportRows=reports.filter(row=>row.approvedOutputReported);
 const outputSummary=approvedReportRows.length===0?'No approved output':reportSingleUnit?amount(preparedReport.output)+' '+reportUnit:'See machine rows · mixed units';
 const postedSummary=approvedReportRows.length===0?'—':reportSingleUnit?amount(preparedReport.linked)+' '+reportUnit:'See machine rows · mixed units';
 const goodSummary=approvedReportRows.length===0?'—':reportSingleUnit?amount(preparedReport.good)+' '+reportUnit:'See machine rows · mixed units';
 const defectSummary=approvedReportRows.length===0?'—':reportSingleUnit?amount(preparedReport.defects)+' '+reportUnit:'See machine rows · mixed units';

 const configure=async(initialize:boolean)=>{
   if(!setup||setup.asset.id!==assetId||!canManage)return;
   setConfiguring(true);
   try{
     const payload=initialize?{plantId:setup.asset.plantId,initialize:true}:{
       plantId:setup.asset.plantId,name:shiftName.trim(),code:shiftCode.trim().toLowerCase(),
       startsAt:shiftStartsAt||null,endsAt:shiftEndsAt||null,
     };
     const res=await api.post('/api/production-surveys/setup',payload);
     if(!res.success)throw new Error(res.error||'Could not configure shifts');
     toast.success('Shift configuration saved');
     setShiftName('');setShiftCode('');setShiftStartsAt('');setShiftEndsAt('');await loadSetup();
   }catch(error){toast.error(error instanceof Error?error.message:'Could not configure shifts');}
   finally{setConfiguring(false);}
 };
 const submit=async()=>{
   if(!setup||setup.asset.id!==assetId||!canEnter||!activePlan){toast.error('Planner must configure this shift before submission');return;}
   setSaving(true);
   try{
     const payload={...form,assetId:setup.asset.id,assetMeterId:form.assetMeterId==='none'?null:form.assetMeterId,
       runtimeMeterId:form.runtimeMeterId==='none'?null:form.runtimeMeterId,
       unit:activePlan.unit,outputQuantity:form.outputQuantity,targetQuantity:activePlan.targetQuantity,
       availableMinutes:activePlan.availableMinutes,
     };
     const res=editingId?await api.put('/api/production-surveys/'+encodeURIComponent(editingId),payload):await api.post('/api/production-surveys',payload);
     if(!res.success)throw new Error(res.error||'Failed to submit shift production');
     toast.success('Shift production submitted for independent verification. The PM meter has not changed.');
     setEditingId(null);
     setForm(current=>({...freshForm(),productionDate:current.productionDate,
       shiftTemplateId:current.shiftTemplateId,assetMeterId:current.assetMeterId,unit:current.unit,
       runtimeMeterId:current.runtimeMeterId, runtimeCounterHours:'',runtimeEvidence:''}));
     await refresh();
   }catch(error){toast.error(error instanceof Error?error.message:'Failed to submit shift production');}
   finally{setSaving(false);}
 };
 const beginCorrection=(row:Row)=>{
   refreshRequestRef.current+=1;
   setupRequestRef.current+=1;
   pmProgressRequestRef.current+=1;
   setSetup(null);setPmProgress(null);
   setEditingId(row.id);
   setMeterChoiceTouched(true);
   setAssetId(row.assetId);
   setForm({
     productionDate:row.productionDate.slice(0,10),shiftTemplateId:row.shiftTemplateId,
     assetMeterId:row.assetMeterId||'none',runtimeMeterId:row.runtimeMeterId||'none',
     runtimeCounterHours:row.runtimeCounterHours==null?'':String(row.runtimeCounterHours),
     runtimeEvidence:row.runtimeEvidence||'',unit:row.unit,
     outputQuantity:String(row.outputQuantity),defectiveQuantity:String(row.defectiveQuantity),startDelayMinutes:String(row.startDelayMinutes),targetQuantity:row.targetQuantity==null?'':String(row.targetQuantity),
     availableMinutes:String(row.availableMinutes),breakMinutes:String(row.breakMinutes),repairMinutes:String(row.repairMinutes),
     inputDeliveryMinutes:String(row.inputDeliveryMinutes),changeoverMinutes:String(row.changeoverMinutes),
     startupCleaningMinutes:String(row.startupCleaningMinutes),otherMinutes:String(row.otherMinutes),
     preventiveMinutes:String(row.preventiveMinutes),notes:row.notes||'',
   });
   window.scrollTo({top:0,behavior:'smooth'});
 };
 const review=async(row:Row,action:'approve'|'reject')=>{
   if(!canManage)return;
   const note=action==='reject'?await showPrompt({title:'Reject production entry?',description:'Return this production entry for correction. Provide a reason for the operator.',label:'Rejection reason',placeholder:'Enter the reason',confirmLabel:'Reject entry',required:true,tone:'destructive'}):'';
   if(action==='reject'&&!note?.trim())return;
   if(action==='approve'&&!await showConfirm({title:"Approve production entry?",description:'Approve '+amount(row.outputQuantity)+' '+row.unit+' for '+row.asset.name+'? This will advance linked output and independently reported hour meters, if configured.',confirmLabel:"Approve entry",tone:'warning'}))return;
   setReviewing(row.id);
   try{
     const res=await api.post('/api/production-surveys/'+encodeURIComponent(row.id)+'/review',{action,note});
     if(!res.success)throw new Error(res.error||'Review failed');
     const data=res.data as {meterPosted?:boolean;runtimeMeterPosted?:boolean;duplicate?:boolean}|undefined;
     toast.success(action==='approve'?(data?.meterPosted||data?.runtimeMeterPosted?'Approved and posted to verified PM meters':'Approved for reporting (no PM meter selected)'):'Returned to production for correction');
     await refresh();await loadSetup();await loadPmProgress();
   }catch(error){toast.error(error instanceof Error?error.message:'Review failed');}
   finally{setReviewing(null);}
 };
 const exportCsv=()=>{
   const headers=['Period','Machine','Machine Code','Product/Design Codes','Shifts Entered','Scheduled Shifts','Unapproved/Missing Shifts','Shift Names','Unit','Gross Production','Defective Production','Good Production','Defect Rate %','Start Delay Min','Target','Available Min','Stoppage Min','Productive Min','Utilization %','Standard Utilization %','Actual Speed per Min','Standard Speed per Min','Productivity per Min','Engineering Efficiency %','Target Achievement %','Period Cumulative Production','All-time Cumulative Production','Repair Min','PM Min','PM Meter Output'];
   const lines=[headers,...reports.map(r=>[dayLabel(r.period),r.machine,r.assetTag,r.productCodes.join(' / '),r.shifts,r.plannedShifts,r.unapprovedOrMissingShifts,r.shiftNames.join(' / '),
     r.unit,reportedProductionValue(r.approvedOutputReported,r.output),reportedProductionValue(r.approvedOutputReported,r.defects),reportedProductionValue(r.approvedOutputReported,r.goodOutput),r.defectRatePct??'',r.startDelayMinutes,r.target,r.availableMinutes,r.downtimeMinutes,r.productiveMinutes,
     r.utilizationPct??'',r.standardUtilizationPct??'',r.speedPerMinute??'',r.standardSpeedPerMinute??'',
     r.productivityPerMinute??'',r.engineeringEfficiencyPct??'',r.targetAchievementPct??'',reportedProductionValue(r.approvedOutputReported,r.workbookCumulativeProduction),r.cumulativeProduction,
     r.repairMinutes,r.preventiveMinutes,r.meterLinkedOutput])];
   const blob=new Blob(['\uFEFF'+lines.map(x=>x.map(csvValue).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
   const url=URL.createObjectURL(blob),a=document.createElement('a');
   a.href=url;a.download='production-survey-'+period+'-'+from+'-'+to+'.csv';
   document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 return <div className="page-content min-w-0 space-y-4" data-testid="production-shift-survey">
   <div className="flex flex-wrap items-center justify-between gap-2">
     <div><h1 className="text-2xl font-bold tracking-tight">Production Survey & PM Usage</h1>
       <p className="text-sm text-muted-foreground">Record actual production per machine and shift. An absent shift is not treated as zero output. Manager-approved quantities feed cumulative PM meters.</p></div>
     <Button variant="outline" onClick={()=>void refresh()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4"/>Refresh</Button>
   </div>
   <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><Factory className="h-4 w-4"/>Select machine</CardTitle>
     <CardDescription>Use a registered asset, not an unlinked text work-centre code, so its production can contribute to meter-based PM.</CardDescription></CardHeader>
     <CardContent><AsyncSearchableSelect value={assetId} onValueChange={value=>{refreshRequestRef.current+=1;setupRequestRef.current+=1;pmProgressRequestRef.current+=1;setSetup(null);setPmProgress(null);setPmProgressError(null);setEditingId(null);setForm(freshForm());setMeterChoiceTouched(false);setAssetId(value);}} fetchOptions={searchMachines} placeholder="Find machine by name or code"/></CardContent>
   </Card>
   {assetId&&setup?.asset.id===assetId&&<div data-testid="production-pm-progress">
     <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-2">
       <div><CardTitle className="flex items-center gap-2 text-base"><Gauge className="h-4 w-4"/>Approved production & runtime → PM thresholds</CardTitle>
       <CardDescription>Read-only status from registered meters and historical PM readings. Recalculates after shift approval.</CardDescription></div>
       <Button size="sm" variant="outline" disabled={pmProgressLoading} onClick={()=>void loadPmProgress()}><RefreshCw className="mr-1 h-4 w-4"/>Refresh usage</Button>
     </div></CardHeader>
     <CardContent className="space-y-3">
       {pmProgressError&&<p role="alert" className="text-sm text-destructive">{pmProgressError}</p>}
       {!pmProgressError&&pmProgressLoading&&!pmProgress&&<p className="text-sm text-muted-foreground">Loading maintenance meter thresholds…</p>}
       {pmProgress?.meters.length===0&&<p className="text-sm text-muted-foreground">No active production-output or operating-hour meter registered. Engineers can create one under Assets → Meters. Historical PM readings may still appear below.</p>}
       {pmProgress&&pmProgress.meters.length>0&&pmProgress.thresholds.length===0&&
         <p className="text-sm text-muted-foreground">Registered output/runtime meters have no active usage-based PM threshold linked. A maintenance planner can assign a meter-based task or schedule using these machine meters.</p>}
       {pmProgress&&pmProgress.thresholds.length>0&&<div className="grid gap-3 sm:grid-cols-2">
         {pmProgress.thresholds.map(item=><div key={item.source+':'+item.id} className="min-w-0 rounded-lg border p-3 space-y-2" data-testid="production-pm-threshold">
           <div className="flex flex-wrap items-start justify-between gap-2">
             <div className="min-w-0"><p className="font-semibold text-sm break-words">{item.description}</p>
               <p className="text-xs text-muted-foreground">{item.source==='task'?'PM task':'Machine PM schedule'} · {item.meterName} ({item.unit}){item.readingSource==='component_operating_hours'?' · Legacy component counter':item.meterId===null?' · Historical meter reading':''}</p></div>
             <Badge variant={item.state==='due'?'destructive':item.state==='approaching'?'outline':'secondary'}>
               {item.state==='due'?'Threshold reached':item.state==='approaching'?'Approaching due':
                 item.state==='awaiting_reading'?'Awaiting reading':'Upcoming'}
             </Badge>
           </div>
           <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs">
             <span>{item.readingSource==='component_operating_hours'?'Component operating hours':'Recorded meter'}: <strong>{item.currentValue===null?'No value':amount(item.currentValue)+' '+item.unit}</strong></span>
             <span>Next threshold: <strong>{amount(item.nextDueReading)} {item.unit}</strong></span>
           </div>
           {item.progressPercent!==null&&<div className="h-2 rounded-full bg-muted overflow-hidden" role="progressbar"
             aria-label={'Progress toward '+item.description} aria-valuemin={0} aria-valuemax={100}
             aria-valuenow={Math.round(item.progressPercent)}>
             <div className="h-full bg-emerald-600" style={{width:item.progressPercent+'%'}}/>
           </div>}
           <p className="text-xs text-muted-foreground">
             {item.remaining===null?'A reviewed first meter reading is needed before the due state can be evaluated.':
               item.remaining===0?'The meter threshold has been reached. Check PM work-order status with the planner.':
               amount(item.remaining)+' '+item.unit+' remaining before this PM threshold.'}
             {!item.autoGenerateWO&&' Planner review may be required.'}
           </p>
           {item.readingSource==='component_operating_hours'&&
             <p className="text-xs text-amber-700 dark:text-amber-300">
               Legacy component-hour PM: this counter is not advanced by approved Production Survey readings.
               A maintenance planner must link the appropriate registered, independently verified runtime meter
               if shift-based meter updates should govern this PM schedule.
             </p>}
         </div>)}
       </div>}
       <p className="text-xs text-muted-foreground">A due meter reading does not prove that a PM work order has already been created or completed. Use PM → Work Orders to confirm the work order and next cycle.</p>
       <p className="text-xs text-muted-foreground">Productive time is calculated as available minutes minus stoppages, not independently measured machine running hours. Runtime-based PM must use a separately verified runtime meter; do not post calculated productive minutes as an actual run-hour reading.</p>
     </CardContent></Card>
   </div>}
   {assetId&&setup?.asset.id===assetId&&<Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><Factory className="h-4 w-4"/>Shift scheduling & production entry</CardTitle>
     <CardDescription>{setup.asset.name} · {setup.asset.assetTag}. Planners assign shift crew and targets; assigned operators enter completed production. Approved output is reconciled with PM meters.</CardDescription></CardHeader>
     <CardContent className="space-y-4">
       {setup.shifts.length===0&&<div className="rounded-lg border border-amber-300 p-3 text-sm">
         {canPlan?'No shift templates yet. Create standard shifts or a custom shift below.':'You have no assigned shift for this machine on the selected date. Contact the production planner.'}
         {canPlan&&<Button className="ml-2" size="sm" variant="outline" disabled={configuring} onClick={()=>void configure(true)}>Create standard shifts</Button>}
       </div>}
       <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 rounded-lg border p-3">
         <div className="space-y-1"><Label>Production date</Label><Input type="date" value={form.productionDate} onChange={e=>setForm(f=>({...f,productionDate:e.target.value,shiftTemplateId:''}))}/></div>
         <div className="space-y-1"><Label>Scheduled shift</Label><Select value={form.shiftTemplateId} onValueChange={v=>setForm(f=>({...f,shiftTemplateId:v}))}>
           <SelectTrigger><SelectValue placeholder={canPlan?'Choose shift to plan':'Choose an assigned shift'}/></SelectTrigger>
           <SelectContent>{setup.shifts.map(s=><SelectItem key={s.id} value={s.id}>{s.name} {s.startsAt&&s.endsAt?'('+s.startsAt+'–'+s.endsAt+')':''}</SelectItem>)}</SelectContent>
         </Select></div>
         {activePlan&&<div className="sm:col-span-2 rounded-md bg-muted/40 p-3 text-sm">
           <strong>{activePlan.productCode||'Product not assigned'}</strong> · Target {amount(activePlan.targetQuantity)} {activePlan.unit}
           <span className="block text-xs text-muted-foreground">Team leader: {activePlan.crew.find(member=>member.isLeader)?.user.fullName||'Not assigned'} · {activePlan.crew.length} crew member(s)</span>
         </div>}
       </div>
       {form.shiftTemplateId&&<div className="rounded-lg border p-3 space-y-3">
         <div className="flex flex-wrap items-center justify-between gap-2">
           <div><p className="font-semibold text-sm">Planner-owned shift standards</p>
             <p className="text-xs text-muted-foreground">Set per machine, date and shift. Daily machine target equals the sum of shift targets. Operators can view, but never edit, these values.</p></div>
           {activePlan&&<Badge variant="secondary">Plan configured</Badge>}
         </div>
         {planError&&<p role="alert" className="text-sm text-destructive">{planError}</p>}
         {plansLoading&&<p className="text-sm text-muted-foreground">Loading planner standards…</p>}
         {!plansLoading&&plans.length>0&&<p className="text-sm text-muted-foreground">
           Configured shift targets for this machine/date: {plans.length} shift(s),
           {' '}{dailyConfiguredTarget===null?'mixed production units':amount(dailyConfiguredTarget)+' '+planUnit}.
           {' '}This is the sum of configured shift targets, not a daily target repeated for each shift.
           {plannedShiftCountsMatch&&plans.length<(plans[0]?.plannedShiftsPerDay??0)&&
             ' Some planned shifts have no standards configured yet.'}
           {!plannedShiftCountsMatch&&' The planned shift count differs between shift plans; review the settings.'}
         </p>}
         {!plansLoading&&!activePlan&&!canPlan&&<p role="alert" className="text-sm text-amber-700 dark:text-amber-300">
           No plan exists for this machine, date and shift. Ask a planner to set targets before entering production.
         </p>}
         {canPlan&&<div className="space-y-3">
           {workbookBenchmark&&<p className="text-xs text-muted-foreground">
             Workbook reference for {setup.asset.assetTag}: standard utilization {workbookBenchmark.utilizationPct}%,
             standard speed {workbookBenchmark.speedYardsPerMinute} yards/min.
             The planner may override these standards for the scheduled shift.
           </p>}
           <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
             {([
               ['plannedShiftsPerDay','Number of shifts per day','1','8','1'],
               ['shiftHours','Hours per shift','0.01','24','any'],
               ['availableMinutes','Available minutes (before stoppages)','0','1440','1'],
               ['plannedBreakMinutes','Allocated break allowance (min)','0','1440','1'],
               ['targetQuantity','Target for this shift','0',undefined,'any'],
               ['unit','Production unit',undefined,undefined,undefined],
               ['standardUtilizationPct','Standard utilization %','0','100','any'],
               ['standardSpeed','Standard speed (units/min)','0',undefined,'any'],
             ] as const).map(([key,label,min,max,step])=><div className="space-y-1" key={key}>
               <Label>{label}</Label><Input type={key==='unit'?'text':'number'} min={min} max={max} step={step}
                 value={planDraft[key]} readOnly={key==='unit'&&Boolean(planDraft.productCode)}
                 onChange={e=>setPlanDraft(p=>({...p,[key]:e.target.value}))}/>
             </div>)}
           </div>
           <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
             <div className="space-y-1"><Label>Scheduled shift start</Label>
               <Input type="time" value={planDraft.startsAt} onChange={e=>setPlanDraft(p=>({...p,startsAt:e.target.value}))}/></div>
             <div className="space-y-1"><Label>Scheduled shift end</Label>
               <Input type="time" value={planDraft.endsAt} onChange={e=>setPlanDraft(p=>({...p,endsAt:e.target.value}))}/></div>
             <p className="text-xs text-muted-foreground self-end">Overnight shifts are supported. The times must match the planned shift duration.</p>
           </div>
           <div className="grid gap-3 sm:grid-cols-2">
             <div className="space-y-1"><Label>Schedule through date (inclusive)</Label>
               <Input type="date" min={form.productionDate} value={planThrough} onChange={e=>setPlanThrough(e.target.value)}/>
               <p className="text-xs text-muted-foreground">Schedule this shift for one day or a continuous range of up to 31 days.</p></div>
             <div className="space-y-1"><Label>Product / design code</Label>
               <Select value={planDraft.productCode||'none'} onValueChange={v=>{
                 const item=products.find(p=>p.code===v);
                 setPlanDraft(prev=>({...prev,productCode:v==='none'?'':v,unit:item?.unit||prev.unit}));
               }}>
                 <SelectTrigger><SelectValue placeholder="Choose machine product"/></SelectTrigger>
                 <SelectContent><SelectItem value="none">No code registered</SelectItem>
                   {products.map(product=><SelectItem key={product.id} value={product.code}>{product.code} · {product.name} ({product.unit})</SelectItem>)}
                 </SelectContent>
               </Select>
             </div>
           </div>
           <div className="rounded-lg border p-3 space-y-3">
             <p className="font-semibold text-sm">Assigned shift team</p>
             <p className="text-xs text-muted-foreground">Only selected workers will be allowed to enter this shift. Mark every operator, then select one team leader.</p>
             <div className="max-h-40 overflow-y-auto grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
               {workers.map(worker=><label key={worker.id} className="flex items-center gap-2 rounded-md border p-2 text-sm cursor-pointer">
                 <input type="checkbox" className="h-4 w-4 shrink-0" checked={crewUserIds.includes(worker.id)}
                   onChange={event=>{
                     setCrewUserIds(current=>event.target.checked?[...current,worker.id]:current.filter(id=>id!==worker.id));
                     if(!event.target.checked&&leaderUserId===worker.id)setLeaderUserId('');
                   }}/>
                 <span>{worker.fullName}<span className="block text-xs text-muted-foreground">{worker.staffId||worker.username}</span></span>
               </label>)}
             </div>
             {workers.length===0&&<p className="text-sm text-amber-700 dark:text-amber-300">No active plant workers available. Assign operators to this plant under User Management first.</p>}
             <div className="space-y-1"><Label>Shift team leader</Label>
               <Select value={leaderUserId} onValueChange={setLeaderUserId}>
                 <SelectTrigger><SelectValue placeholder="Choose an assigned worker"/></SelectTrigger>
                 <SelectContent>{workers.filter(worker=>crewUserIds.includes(worker.id)).map(worker=>
                   <SelectItem key={worker.id} value={worker.id}>{worker.fullName}</SelectItem>)}</SelectContent>
               </Select>
             </div>
           </div>
           <div className="rounded-lg border p-3 space-y-3">
             <p className="font-semibold text-sm">Register product / design code on this machine</p>
             <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
               <Input placeholder="Design code e.g. DC-100" value={newProduct.code} onChange={e=>setNewProduct(p=>({...p,code:e.target.value}))}/>
               <Input placeholder="Product description" value={newProduct.name} onChange={e=>setNewProduct(p=>({...p,name:e.target.value}))}/>
               <Input placeholder="Unit, e.g. yards" value={newProduct.unit} onChange={e=>setNewProduct(p=>({...p,unit:e.target.value}))}/>
               <Button size="sm" variant="outline" disabled={savingProduct||!newProduct.code.trim()||!newProduct.name.trim()||!newProduct.unit.trim()}
                 onClick={()=>void saveProduct()}>{savingProduct?'Saving…':'Add machine design'}</Button>
             </div>
           </div>
           <Button size="sm" disabled={planning||!planDraft.targetQuantity||!planDraft.unit.trim()||!planDraft.startsAt||!planDraft.endsAt||!leaderUserId||
             !crewUserIds.length||(products.length>0&&!planDraft.productCode)}
             onClick={()=>void savePlan()}>{planning?'Scheduling…':activePlan?'Update shift & roster':'Publish shift schedule & targets'}</Button>
         </div>}
         {activePlan&&!canPlan&&<p className="text-sm">
           {activePlan.plannedShiftsPerDay} planned shift(s) · {activePlan.shiftHours} hours/shift ·
           Target {amount(activePlan.targetQuantity)} {activePlan.unit} · {activePlan.availableMinutes} available minutes
         </p>}
       </div>}
       <h3 className="text-base font-semibold">Shift production entry</h3>
       <p className="text-xs text-muted-foreground">Operator fields below are editable only for assigned shifts. Values remain pending until independent approval.</p>
       <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
         <div className="space-y-1"><Label>Product / design code (planner)</Label><Input value={activePlan?.productCode||''} disabled placeholder="Select a planned shift"/></div>
         <div className="space-y-1"><Label>Shift leader (planner)</Label><Input value={activePlan?.crew.find(member=>member.isLeader)?.user.fullName||''} disabled/></div>
         <div className="space-y-1"><Label>Production meter (optional)</Label><Select value={form.assetMeterId} onValueChange={v=>{setMeterChoiceTouched(true);setForm(f=>({...f,assetMeterId:v,unit:setup.meters.find(m=>m.id===v)?.unit||f.unit}));}}>
           <SelectTrigger><SelectValue placeholder="Select PM output meter"/></SelectTrigger><SelectContent>
             <SelectItem value="none">Reporting only · no PM posting</SelectItem>
             {setup.meters.map(m=><SelectItem key={m.id} value={m.id}>{m.name} ({m.unit}, current {amount(m.currentValue)})</SelectItem>)}
           </SelectContent></Select></div>
         <div className="space-y-1"><Label>Observed running-hour meter (optional)</Label>
          <Select value={form.runtimeMeterId} onValueChange={v=>setForm(f=>({...f,runtimeMeterId:v,
            runtimeCounterHours:v==='none'?'':f.runtimeCounterHours,
            runtimeEvidence:v==='none'?'':f.runtimeEvidence}))}>
            <SelectTrigger aria-label="Observed running-hour meter"><SelectValue placeholder="Select machine hour meter"/></SelectTrigger>
            <SelectContent><SelectItem value="none">No actual hour-meter reading</SelectItem>
              {(setup.runtimeMeters||[]).map(m=><SelectItem key={m.id} value={m.id}>{m.name} ({m.unit}; last approved {amount(m.currentValue)})</SelectItem>)}
            </SelectContent>
          </Select></div>
        <div className="space-y-1"><Label>Actual cumulative hour-meter reading</Label>
          <Input type="number" min="0" step="any" value={form.runtimeCounterHours}
            disabled={form.runtimeMeterId==='none'} placeholder="As observed on physical meter"
            onChange={e=>setForm(f=>({...f,runtimeCounterHours:e.target.value}))}/>
        </div>
        <div className="space-y-1"><Label>Hour-meter source / evidence</Label>
          <Input value={form.runtimeEvidence} maxLength={255} disabled={form.runtimeMeterId==='none'}
            placeholder="Panel hour meter, SCADA tag..."
            onChange={e=>setForm(f=>({...f,runtimeEvidence:e.target.value}))}/>
        </div>
        <div className="space-y-1"><Label>Output unit (planner)</Label><Input value={activePlan?.unit||''} disabled placeholder="Planner will specify units"/></div>
         <div className="space-y-1"><Label>Total production (gross) *</Label><Input type="number" min="0" step="any" value={form.outputQuantity} onChange={e=>setForm(f=>({...f,outputQuantity:e.target.value}))}/></div>
         <div className="space-y-1"><Label>Defective goods / output *</Label><Input type="number" min="0" max={form.outputQuantity||undefined} step="any" value={form.defectiveQuantity} onChange={e=>setForm(f=>({...f,defectiveQuantity:e.target.value}))}/></div>
         <div className="space-y-1"><Label>Time start delay (minutes)</Label><Input type="number" min="0" max="1440" step="1" value={form.startDelayMinutes} onChange={e=>setForm(f=>({...f,startDelayMinutes:e.target.value}))}/></div>
         <div className="rounded-lg bg-muted/40 p-3 text-sm"><p>Good output (gross − defects)</p>
           <strong>{Math.max(0,(Number(form.outputQuantity)||0)-(Number(form.defectiveQuantity)||0)).toLocaleString('en-GH',{maximumFractionDigits:2})} {activePlan?.unit||''}</strong>
         </div>
         <div className="space-y-1"><Label>Production target (planner)</Label><Input type="number" value={activePlan?.targetQuantity??''} disabled/></div>
         <div className="space-y-1"><Label>Available minutes (planner)</Label><Input type="number" value={activePlan?.availableMinutes??''} disabled/></div>
         <div className="rounded-lg bg-muted/40 p-3 text-sm"><p>Productive time</p><strong>{productive>=0?productive.toLocaleString()+' min':'Invalid stoppage totals'}</strong>
           <p className="text-xs text-muted-foreground">Downtime: {stopped} min</p></div>
       </div>
       <div className="space-y-2"><p className="text-sm font-semibold">Stoppages (minutes, from engineer's survey)</p>
         <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
           {stoppageFields.map(([key,label])=><div key={key} className="space-y-1"><Label>{label}</Label>
             <Input type="number" min="0" max="1440" step="1" value={form[key]} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}/></div>)}
         </div>
       </div>
       <p className="text-xs text-muted-foreground">Actual running hours must be read independently from a physical operating-hours counter or validated telemetry. The counter is cumulative, not a per-shift estimate. The recorded value remains pending until a different user approves it. Never substitute calculated productive minutes.</p>
       <div className="space-y-1"><Label>Operator notes / observations</Label><Textarea rows={2} value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))} placeholder="Abnormal sound, input shortage, breakdown, production constraints..."/></div>
       {editingId&&<p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/20 dark:text-amber-200">Correcting a rejected shift. Submit again for a different production manager to verify. This does not touch any approved meter reading.</p>}
       <div className="flex flex-wrap justify-between gap-2">
         <p className="max-w-xl text-xs text-muted-foreground">{selectedMeter?'After independent approval, output increments the selected meter; existing usage-based PM tasks read its cumulative value.':'No production meter selected. This record will appear in reports but cannot trigger a quantity-based PM schedule.'}</p>
         <div className="flex flex-wrap gap-2">
           {editingId&&<Button variant="outline" onClick={()=>{setEditingId(null);setForm(freshForm());}}>Cancel correction</Button>}
           {canEnter&&<Button onClick={()=>void submit()} disabled={saving||plansLoading||!activePlan||!form.shiftTemplateId||!form.outputQuantity||!chosenUnit||productive<0||Number(form.defectiveQuantity)>Number(form.outputQuantity)}>
             <ClipboardCheck className="mr-2 h-4 w-4"/>{saving?'Submitting…':editingId?'Resubmit corrected shift':'Submit shift production'}
           </Button>}
         </div>
       </div>
       {canPlan&&<div className="rounded-lg border p-3 space-y-2"><p className="text-sm font-semibold">Configure shift templates (planner)</p>
         <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
           <Input placeholder="Shift name e.g. Weekend A" value={shiftName} onChange={e=>setShiftName(e.target.value)}/>
           <Input placeholder="Code e.g. weekend_a" value={shiftCode} onChange={e=>setShiftCode(e.target.value)}/>
           <div className="space-y-1"><Label>Start (optional)</Label><Input type="time" value={shiftStartsAt} onChange={e=>setShiftStartsAt(e.target.value)}/></div>
           <div className="space-y-1"><Label>End (optional)</Label><Input type="time" value={shiftEndsAt} onChange={e=>setShiftEndsAt(e.target.value)}/></div>
           <Button variant="outline" disabled={configuring||!shiftName.trim()||!shiftCode.trim()||(Boolean(shiftStartsAt)!==Boolean(shiftEndsAt))}
             onClick={()=>void configure(false)}><Plus className="mr-1 h-4 w-4"/>Add Shift</Button>
         </div><p className="text-xs text-muted-foreground">Custom and overnight shifts are supported. When times are provided, operators cannot submit before the scheduled end time.</p>
       </div>}
     </CardContent></Card>}
   {reportError&&<div role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">Production records and report figures could not be loaded: {reportError}</div>}
   <Card><CardHeader><CardTitle className="text-base">Production performance reports</CardTitle>
     <CardDescription>Approved production only. Daily, Sunday–Saturday weekly, monthly, quarterly and yearly summaries; missing shifts are not zero.</CardDescription></CardHeader>
     <CardContent className="space-y-3">
       <div className="flex flex-wrap items-end gap-3">
         <div className="space-y-1"><Label>From</Label><Input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></div>
         <div className="space-y-1"><Label>To</Label><Input type="date" value={to} onChange={e=>setTo(e.target.value)}/></div>
         <div className="space-y-1"><Label>Report period</Label><Select value={period} onValueChange={v=>setPeriod(v as 'day'|'week'|'month'|'quarter'|'year')}>
           <SelectTrigger className="w-40"><SelectValue/></SelectTrigger><SelectContent>
             <SelectItem value="day">Daily</SelectItem><SelectItem value="week">Weekly</SelectItem>
             <SelectItem value="month">Monthly</SelectItem><SelectItem value="quarter">Quarterly</SelectItem>
             <SelectItem value="year">Yearly</SelectItem>
           </SelectContent>
         </Select></div>
         <Button variant="outline" onClick={exportCsv} disabled={!reports.length}><Download className="mr-2 h-4 w-4"/>Export CSV</Button>
       </div>
       <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
         {[[ 'Gross production',outputSummary],['Good production',goodSummary],['Defective production',defectSummary],
           ['Recorded shifts',preparedReport.shifts],['Downtime',amount(preparedReport.stoppage)+' min'],['Posted to PM meters',postedSummary]].map(([label,value])=>
           <div key={String(label)} className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="font-bold text-lg">{value}</p></div>)}
       </div>
       <div className="overflow-x-auto rounded-lg border">
         <table className="w-full min-w-[900px] text-sm"><thead className="bg-muted/50 text-left"><tr>
           {['Period','Machine','Design codes','Approved / Planned shifts','Gross','Defects','Good output','Defect %','Target','Unit','Downtime','Productive','Utilization','Std Util.','Actual Speed','Std Speed','Productivity','Engineering Eff.','Target %','Period output','All-time cumulative','PM-linked'].map(name=><th key={name} className="p-2 font-semibold">{name}</th>)}
         </tr></thead><tbody>{reports.map(r=><tr key={r.period+':'+r.assetId+':'+r.unit} className="border-t">
           <td className="p-2 whitespace-nowrap">{dayLabel(r.period)}</td><td className="p-2">{r.machine}<span className="block text-xs text-muted-foreground">{r.assetTag}</span></td>
           <td className="p-2 whitespace-nowrap">{r.productCodes.join(', ')||'—'}</td>
           <td className="p-2">{r.shifts} / {r.plannedShifts}
             <span className="block text-xs text-muted-foreground">{r.shiftNames.join(', ')}</span>
             {r.unapprovedOrMissingShifts>0&&<span className="block text-xs text-amber-700 dark:text-amber-300">{r.unapprovedOrMissingShifts} awaiting approval or unreported</span>}</td>
           <td className="p-2 text-right tabular-nums">{r.approvedOutputReported?amount(r.output):'—'}</td>
           <td className="p-2 text-right tabular-nums">{r.approvedOutputReported?amount(r.defects):'—'}</td>
           <td className="p-2 text-right tabular-nums">{r.approvedOutputReported?amount(r.goodOutput):'—'}</td>
           <td className="p-2">{pct(r.defectRatePct)}</td><td className="p-2 text-right tabular-nums">{amount(r.target)}</td>
           <td className="p-2">{r.unit}</td><td className="p-2 text-right tabular-nums">{r.downtimeMinutes}</td>
           <td className="p-2 text-right tabular-nums">{r.productiveMinutes}</td><td className="p-2">{pct(r.utilizationPct)}</td>
           <td className="p-2">{pct(r.standardUtilizationPct)}</td>
           <td className="p-2 text-right tabular-nums">{r.speedPerMinute==null?'—':amount(r.speedPerMinute)}</td>
           <td className="p-2 text-right tabular-nums">{r.standardSpeedPerMinute==null?'—':amount(r.standardSpeedPerMinute)}</td>
           <td className="p-2 text-right tabular-nums">{r.productivityPerMinute==null?'—':amount(r.productivityPerMinute)}</td>
           <td className="p-2">{pct(r.engineeringEfficiencyPct)}</td><td className="p-2">{pct(r.targetAchievementPct)}</td>
           <td className="p-2 text-right tabular-nums">{r.approvedOutputReported?amount(r.workbookCumulativeProduction):'—'}</td>
           <td className="p-2 text-right tabular-nums">{amount(r.cumulativeProduction)}</td>
           <td className="p-2 text-right tabular-nums">{amount(r.meterLinkedOutput)}</td>
         </tr>)}</tbody></table>
         {!reports.length&&!loading&&!reportError&&<div className="p-6 text-center text-sm text-muted-foreground">No scheduled or approved production shifts match this report window.</div>}
       </div>
     </CardContent></Card>
   <Card><CardHeader><CardTitle className="text-base">Recorded shifts & independent approval</CardTitle>
     <CardDescription>Submitted figures are visible before review but never advance the PM meter. A second user must verify the report.</CardDescription></CardHeader>
     <CardContent className="overflow-x-auto">
       <table className="w-full min-w-[800px] text-sm"><thead className="bg-muted/50 text-left"><tr>
         {['Date','Machine','Shift','Design','Gross','Defects','Good','Unit','Status','PM Meter','Operator','Review'].map(name=><th key={name} className="p-2">{name}</th>)}
       </tr></thead><tbody>{rows.map(row=><tr key={row.id} className="border-t">
         <td className="p-2 whitespace-nowrap">{dayLabel(row.productionDate)}</td>
         <td className="p-2">{row.asset.name}<span className="block text-xs text-muted-foreground">{row.asset.assetTag}</span></td>
         <td className="p-2">{row.shift.name}</td><td className="p-2">{row.productCode||'—'}</td>
         <td className="p-2 tabular-nums">{amount(row.outputQuantity)}</td>
         <td className="p-2 tabular-nums">{amount(row.defectiveQuantity)}</td>
         <td className="p-2 tabular-nums">{amount(row.outputQuantity-row.defectiveQuantity)}</td><td className="p-2">{row.unit}</td>
         <td className="p-2"><Badge variant={row.status==='approved'?'secondary':row.status==='rejected'?'destructive':'outline'}>{row.status}</Badge></td>
         <td className="p-2">{row.meterReadingId?'Output posted':row.assetMeterId?'Output pending':'Output not linked'}
          {row.runtimeMeterId&&<span className="block text-xs">{row.runtimeMeterReadingId
            ? 'Hour meter posted ('+amount(row.runtimeCounterHours??0)+' h)'
            : 'Hour meter pending ('+amount(row.runtimeCounterHours??0)+' h)'}</span>}</td>
         <td className="p-2">{row.recordedBy.fullName}</td>
         <td className="p-2">{canManage&&row.status==='submitted'&&row.recordedById!==useAuthStore.getState().user?.id?
           <div className="flex gap-1"><Button disabled={reviewing===row.id} size="sm" onClick={()=>void review(row,'approve')}>Approve</Button>
             <Button disabled={reviewing===row.id} variant="outline" size="sm" onClick={()=>void review(row,'reject')}>Reject</Button></div>:
           row.status==='rejected'&&row.recordedById===useAuthStore.getState().user?.id?
             <div className="space-y-1"><p className="max-w-48 break-words text-xs text-destructive">{row.reviewNote}</p>
               <Button size="sm" variant="outline" onClick={()=>beginCorrection(row)}>Correct & Resubmit</Button></div>:
           <span className="text-xs text-muted-foreground">{row.reviewedBy?.fullName||'Awaiting other reviewer'}</span>}</td>
       </tr>)}</tbody></table>
       {!rows.length&&<p className="p-4 text-sm text-muted-foreground">No shift entries for this selection. This does not prove that production was zero.</p>}
     </CardContent>
   </Card>
 </div>;
}
