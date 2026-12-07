import { db } from '@/lib/db';
import type { Prisma } from '@prisma/client';

export interface TechnicianLocation {
  technicianId: string;
  technicianName: string;
  latitude: number | null;
  longitude: number | null;
  timestamp: string;
  accuracy: number | null;
  speed: number | null;
  batteryLevel: number | null;
}
export interface NearbyAsset {
  assetId: string;
  assetName: string;
  assetTag: string | null;
  distance: number;
  bearing: number;
  estimatedTravelTime: number; // seconds, straight-line walking estimate
  status: string;
  criticality: string;
  workOrdersOpen: number | null;
  lastMaintenance: string | null;
}
export interface RouteOptimization {
  totalDistance: number;
  totalDuration: number;
  waypoints: Array<{ assetId: string; assetName: string; sequence: number; eta: string }>;
  savingsPercentage: number;
  method: 'straight-line-nearest-neighbor';
  estimatedWalkingSpeedMPerMinute: number;
}
export class FieldInputError extends Error {}
export class FieldAssetUnavailableError extends Error {}
const SPEED = 80;
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
export function validCoordinates(lat: unknown, lon: unknown): boolean {
  return typeof lat==='number'&&Number.isFinite(lat)&&Math.abs(lat)<=90&&typeof lon==='number'&&Number.isFinite(lon)&&Math.abs(lon)<=180;
}
export function parseFieldCoordinates(location: string | null): [number, number] | null {
  if(!location)return null;
  const parts=location.split(',').map(p=>p.trim());
  if(parts.length!==2||parts.some(p=>!decimal.test(p)))return null;
  const [lat,lon]=parts.map(Number);
  return validCoordinates(lat,lon)?[lat,lon]:null;
}
const travelSeconds=(meters:number)=>Math.round(meters/SPEED*60);
const select={id:true,name:true,assetTag:true,status:true,criticality:true,location:true} as const;
const noAssets:Prisma.AssetWhereInput={id:{in:[]}};
export class FieldIntelligenceService {
  static async logLocation(_data: {technicianId:string;latitude:number;longitude:number;accuracy?:number;speed?:number;batteryLevel?:number}): Promise<void> {
    // No persistent, consented location store is installed. Do not log precise coordinates as a fallback.
    void _data;
    throw new Error('Technician location storage is not configured');
  }

  static async findNearbyAssets(latitude:number,longitude:number,radiusMeters=500,limit=20,assetScope:Prisma.AssetWhereInput=noAssets,orderScope?:Prisma.WorkOrderWhereInput):Promise<NearbyAsset[]> {
    if(!validCoordinates(latitude,longitude)||!Number.isFinite(radiusMeters)||radiusMeters<=0||radiusMeters>100000||!Number.isInteger(limit)||limit<1||limit>100)throw new FieldInputError('Invalid search bounds');
    const assets=await db.asset.findMany({where:{AND:[assetScope,{location:{not:null}}]},take:5001,orderBy:{id:'asc'},select});
    if(assets.length>5000)throw new FieldInputError('Search scope too broad; select a plant');
    const nearby:NearbyAsset[]=[];
    for(const asset of assets){
      const coordinates=parseFieldCoordinates(asset.location);if(!coordinates)continue;
      const [lat,lon]=coordinates;
      const distance=this.haversineDistance(latitude,longitude,lat,lon);if(distance>radiusMeters)continue;
      nearby.push({assetId:asset.id,assetName:asset.name,assetTag:asset.assetTag,distance:Math.round(distance),bearing:Math.round(this.calculateBearing(latitude,longitude,lat,lon))%360,estimatedTravelTime:travelSeconds(distance),status:asset.status,criticality:asset.criticality,workOrdersOpen:null,lastMaintenance:null});
    }
    nearby.sort((a,b)=>a.distance-b.distance||a.assetId.localeCompare(b.assetId));
    const result=nearby.slice(0,limit);
    if(orderScope&&result.length){
      const counts=await db.workOrder.groupBy({by:['assetId'],where:{AND:[orderScope,{assetId:{in:result.map(a=>a.assetId)},status:{notIn:['completed','verified','closed','cancelled']}}]},_count:{_all:true}});
      const byAsset=new Map(counts.map(c=>[c.assetId,c._count._all]));
      for(const asset of result)asset.workOrdersOpen=byAsset.get(asset.assetId)??0;
    }
    return result;
  }

  static async optimizeRoute(startLat:number,startLon:number,assetIds:string[],assetScope:Prisma.AssetWhereInput=noAssets):Promise<RouteOptimization>{
    if(!validCoordinates(startLat,startLon)||!Array.isArray(assetIds)||assetIds.length<1||assetIds.length>100||assetIds.some(id=>typeof id!=='string'||!id.trim()||id.length>128)||new Set(assetIds).size!==assetIds.length)throw new FieldInputError('Invalid route request');
    const rows=await db.asset.findMany({where:{AND:[assetScope,{id:{in:assetIds}}]},select});
    if(rows.length!==assetIds.length)throw new FieldAssetUnavailableError('Route asset unavailable');
    const byId=new Map(rows.map(row=>[row.id,row]));
    const points=assetIds.map(id=>{const asset=byId.get(id);if(!asset)throw new FieldAssetUnavailableError('Route asset unavailable');const coords=parseFieldCoordinates(asset.location);if(!coords)throw new FieldAssetUnavailableError('Route asset coordinates unavailable');return {asset,coords};});
    const length=(path:typeof points)=>{let lat=startLat,lon=startLon,total=0;for(const point of path){total+=this.haversineDistance(lat,lon,...point.coords);[lat,lon]=point.coords;}return total;};
    const baseline=length(points);
    const remaining=[...points],ordered:typeof points=[];
    let lat=startLat,lon=startLon;
    while(remaining.length){remaining.sort((a,b)=>this.haversineDistance(lat,lon,...a.coords)-this.haversineDistance(lat,lon,...b.coords)||a.asset.id.localeCompare(b.asset.id));const point=remaining.shift()!;ordered.push(point);[lat,lon]=point.coords;}
    // Never return a heuristic route worse than the requested sequence.
    const selected=length(ordered)<=baseline?ordered:points;
    let distance=0;[lat,lon]=[startLat,startLon];const started=Date.now();
    const waypoints=selected.map((point,index)=>{distance+=this.haversineDistance(lat,lon,...point.coords);[lat,lon]=point.coords;return {assetId:point.asset.id,assetName:point.asset.name,sequence:index+1,eta:new Date(started+travelSeconds(distance)*1000).toISOString()};});
    return {totalDistance:Math.round(distance),totalDuration:travelSeconds(distance),waypoints,savingsPercentage:baseline>0?Math.round(Math.max(0,1-distance/baseline)*1000)/10:0,method:'straight-line-nearest-neighbor',estimatedWalkingSpeedMPerMinute:SPEED};
  }
  static haversineDistance(lat1:number,lon1:number,lat2:number,lon2:number):number {
    const rad=Math.PI/180;const a=Math.sin((lat2-lat1)*rad/2)**2+Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin((lon2-lon1)*rad/2)**2;
    const bounded=Math.max(0,Math.min(1,a));return 6371000*2*Math.atan2(Math.sqrt(bounded),Math.sqrt(1-bounded));
  }
  static calculateBearing(lat1:number,lon1:number,lat2:number,lon2:number):number {
    const rad=Math.PI/180,dLon=(lon2-lon1)*rad;
    return (Math.atan2(Math.sin(dLon)*Math.cos(lat2*rad),Math.cos(lat1*rad)*Math.sin(lat2*rad)-Math.sin(lat1*rad)*Math.cos(lat2*rad)*Math.cos(dLon))/rad+360)%360;
  }
}
