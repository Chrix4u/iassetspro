/** A durable recovery obligation must precede opening the executor.
 * The caller holds the deployment lock throughout this operation. */
export async function withExecutorLifecycle<T>(deps:{
 record:()=>Promise<void>;
 open:()=>Promise<void>;
 close:()=>Promise<void>;
 verifyClosed:()=>Promise<void>;
 clear:()=>Promise<void>;
}, work:()=>Promise<T>):Promise<T>{
 await deps.record();
 try{
  await deps.open();
  return await work();
 }finally{
  await deps.close();
  await deps.verifyClosed();
  await deps.clear();
 }
}
