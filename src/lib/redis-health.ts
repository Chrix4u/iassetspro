import Redis from 'ioredis';

type Connection={connect():Promise<unknown>;ping():Promise<string>;disconnect():void;on(event:'error',listener:()=>void):unknown};
type Result={status:'healthy'|'degraded'|'not_configured';latencyMs:number};
type Factory=(url:string)=>Connection;
const create:Factory=url=>new Redis(url,{lazyConnect:true,enableReadyCheck:false,enableOfflineQueue:false,maxRetriesPerRequest:0,retryStrategy:()=>null,connectTimeout:1500,commandTimeout:1500});

/** Bounded authenticated PING, no keys or queues created, no memory fallback. */
export async function probeRedis(url:string,make:Factory=create,deadlineMs=2000):Promise<Result>{
 const started=Date.now();
 let conn:Connection|undefined,timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const u=new URL(url);
  if(!['redis:','rediss:'].includes(u.protocol)||!u.hostname)throw new Error('Invalid Redis endpoint');
  conn=make(url);conn.on('error',()=>{});
  const client=conn;
  const result=await Promise.race([
   (async()=>{await client.connect();return await client.ping()==='PONG';})(),
   new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),deadlineMs);}),
  ]);
  return {status:result?'healthy':'degraded',latencyMs:Math.max(0,Date.now()-started)};
 }catch{return {status:'degraded',latencyMs:Math.max(0,Date.now()-started)};}
 finally{if(timer)clearTimeout(timer);try{conn?.disconnect();}catch{/* best effort after the bounded probe */}}
}
/** Coalesce concurrent public health checks and limit connection churn per process. */
export function createRedisHealthReader(probe=(url:string)=>probeRedis(url),clock=()=>Date.now()){
 let current:{url:string;promise:Promise<Result>;expires:number}|undefined;
 return async (raw:string|undefined,required:boolean):Promise<Result>=>{
  const url=raw?.trim();
  if(!url)return {status:required?'degraded':'not_configured',latencyMs:0};
  if(current?.url===url&&current.expires>clock())return current.promise;
  const entry={url,promise:Promise.resolve().then(()=>probe(url)).catch(():Result=>({status:'degraded',latencyMs:0})),expires:Infinity};
  current=entry;
  try{return await entry.promise;}finally{entry.expires=clock()+1000;}
 };
}
export const readRedisHealth=createRedisHealthReader();
