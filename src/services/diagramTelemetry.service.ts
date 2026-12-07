import { db } from '@/lib/db';
import type { Prisma } from '@prisma/client';
import { getPlantFilterWhere, type PlantScopeResult } from '@/lib/plant-scope';

export interface TelemetryOverlayConfig {
  diagramId: string;
  refreshInterval: number;
  sources: TelemetrySourceConfig[];
}
export interface TelemetrySourceConfig {
  nodeId: string;
  telemetrySourceId: string;
  mappingType: 'direct' | 'computed' | 'aggregate';
  targetField: string;
  transform?: string;
  unit?: string;
}
export interface TelemetrySnapshot {
  nodeId: string;
  field: string;
  value: number | string | null;
  unit: string;
  timestamp: string;
  quality: 'good' | 'uncertain' | 'bad';
  sourceId: string;
}
type DiagramNode = Record<string, unknown>;
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const allowedField = (field: string) => field === 'value' || field === 'currentValue';
const nonblank = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

export class DiagramTelemetryService {
  static buildOverlayConfig(diagramId: string, nodes: DiagramNode[]): TelemetryOverlayConfig {
    const sources: TelemetrySourceConfig[] = [];
    const counts = new Map<string, number>();
    for (const node of nodes) if (record(node) && nonblank(node.id)) counts.set(node.id, (counts.get(node.id) ?? 0) + 1);
    for (const node of nodes) {
      if (!record(node) || !nonblank(node.id) || counts.get(node.id) !== 1 || !record(node.data) || !nonblank(node.data.tag)) continue;
      if (node.type !== 'instrumentNode' && node.type !== 'sensorNode') continue;
      sources.push({nodeId:node.id,telemetrySourceId:node.data.tag,mappingType:'direct',targetField:node.type==='instrumentNode'?'value':'currentValue',unit:typeof node.data.unit==='string'?node.data.unit:''});
    }
    return {diagramId,refreshInterval:5000,sources};
  }

  static async fetchSnapshots(sources: TelemetrySourceConfig[], plantId: string | null, tx: Prisma.TransactionClient): Promise<TelemetrySnapshot[]> {
    if (!plantId) return []; // A diagram without a plant cannot resolve an industrial tag safely.
    const snapshots: TelemetrySnapshot[] = [];
    for (const source of sources) {
      if (!allowedField(source.targetField) || source.mappingType !== 'direct') continue;
      const matches = await tx.telemetryMapping.findMany({where:{externalId:source.telemetrySourceId,isActve:true,source:{is:{plantId,isActive:true}}},select:{id:true,sourceId:true,parameterUnit:true},take:2});
      if (matches.length !== 1) continue;
      const mapping=matches[0];
      // Never relabel incompatible engineering units or convert without a reviewed rule.
      if (source.unit && source.unit !== mapping.parameterUnit) continue;
      const stream=await tx.telemetryStream.findFirst({where:{mappingId:mapping.id,sourceId:mapping.sourceId,source:{is:{plantId,isActive:true}}},orderBy:[{timestamp:'desc'},{id:'desc'}],select:{value:true,quality:true,timestamp:true}});
      if (!stream || !finite(stream.value) || !finite(stream.quality) || stream.quality<0 || stream.quality>100 || !Number.isFinite(stream.timestamp.getTime())) continue;
      const quality=stream.quality>=80?'good':stream.quality>=50?'uncertain':'bad';
      snapshots.push({nodeId:source.nodeId,field:source.targetField,value:stream.value,unit:mapping.parameterUnit??'',timestamp:stream.timestamp.toISOString(),quality,sourceId:mapping.sourceId});
    }
    return snapshots;
  }

  static applyToNodes(nodes: DiagramNode[], snapshots: TelemetrySnapshot[]): DiagramNode[] {
    return nodes.map(node=>{
      const matching=snapshots.filter(s=>s.nodeId===node.id && allowedField(s.field));
      if (!matching.length) return node;
      const data={...(record(node.data)?node.data:{})};
      for (const snap of matching) {data[snap.field]=snap.value;data.quality=snap.quality;data.lastUpdate=snap.timestamp;}
      return {...node,data};
    });
  }

  // These are observed threshold comparisons, NOT certified real-time safety alarms.
  // No critical escalation is inferred from an arbitrary percentage of a threshold.
  static getAlarmStatus(nodes: DiagramNode[], snapshots: TelemetrySnapshot[]) {
    const alarms:Array<{nodeId:string;tag:string;alarmType:'high'|'low';severity:'warning';value:number;threshold:number;message:string;observedAt:string}>=[];
    for(const node of nodes){
      if(node.type!=='instrumentNode'||!nonblank(node.id)||!record(node.data)||!nonblank(node.data.tag))continue;
      const snap=snapshots.find(s=>s.nodeId===node.id&&s.field==='value'&&s.quality==='good');
      if(!snap||!finite(snap.value)||!nonblank(node.data.unit)||node.data.unit!==snap.unit)continue;
      const {alarmHigh,alarmLow,tag}=node.data;
      if(finite(alarmHigh)&&finite(alarmLow)&&alarmLow>=alarmHigh)continue;
      for(const [alarmType,threshold] of [['high',alarmHigh],['low',alarmLow]] as const){
        if(!finite(threshold)||!(alarmType==='high'?snap.value>threshold:snap.value<threshold))continue;
        alarms.push({nodeId:node.id,tag,alarmType,severity:'warning',value:snap.value,threshold,message:`${tag}: observed ${alarmType} threshold breach`,observedAt:snap.timestamp});
      }
    }
    return alarms;
  }

  static async readOverlay(diagramId: string, scope: PlantScopeResult) {
    if(scope.denyAccess)return null;
    return db.$transaction(async tx=>{
      const diagram=await tx.systemDiagram.findFirst({where:{id:diagramId,isActive:true,...getPlantFilterWhere(scope)},select:{id:true,plantId:true,nodes:true,asset:{select:{plantId:true}}}});
      if(!diagram || (diagram.asset && diagram.asset.plantId!==diagram.plantId))return null;
      const raw:unknown=JSON.parse(diagram.nodes||'[]');
      if(!Array.isArray(raw)||raw.length>5000)throw new Error('Invalid diagram nodes');
      const nodes=raw.filter(record);
      const config=this.buildOverlayConfig(diagram.id,nodes);
      if(config.sources.length>200)throw new Error('Overlay source limit exceeded');
      const snapshots=await this.fetchSnapshots(config.sources,diagram.plantId,tx);
      return {config,snapshots,alarms:this.getAlarmStatus(nodes,snapshots),timestamp:new Date().toISOString()};
    },{isolationLevel:'RepeatableRead',timeout:15000});
  }
}
