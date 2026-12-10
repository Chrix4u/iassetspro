import {constants} from 'node:fs';
import {lstat,mkdir,open,realpath,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

export interface BackupEntry {
 id:string;date:string;type:'Automatic'|'Manual';size:string;status:'completed'|'failed';recordCount?:number;createdBy?:string;version?:string;
}
const limit=1024*1024;
/** Dedicated data belongs to the installation, never to an immutable release. */
export function backupHistoryDirectory(installationId:string|undefined,cwd:string){
 if(!installationId)return join(cwd,'data');
 if(!/^[a-z][a-z0-9-]{0,29}$/.test(installationId))throw new Error('Invalid installation identity');
 return '/var/lib/iassetspro-customers/'+installationId+'/app/data';
}
export function createBackupHistory(directory:string,dedicated:boolean){
 let queue=Promise.resolve();
 async function ensure(){
  if(!dedicated)await mkdir(directory,{recursive:true});
  const s=await lstat(directory);
  if(!s.isDirectory()||s.isSymbolicLink()||dedicated&&(await realpath(directory)!==directory||s.uid!==process.getuid?.()||(s.mode&0o077)!==0))throw new Error('Backup history storage unavailable');
 }
 async function read():Promise<BackupEntry[]>{
  await ensure();let fd;
  try{fd=await open(join(directory,'backups.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}
  catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return [];throw e;}
  try{
   const s=await fd.stat();if(!s.isFile()||s.nlink!==1||s.size>limit||dedicated&&(s.uid!==process.getuid?.()||(s.mode&0o077)!==0))throw new Error('Invalid backup history file');
   const raw:unknown=JSON.parse((await fd.readFile()).toString('utf8'));
   if(!Array.isArray(raw)||raw.length>1000||raw.some(e=>!e||typeof e!=='object'||typeof e.id!=='string'||typeof e.date!=='string'||typeof e.size!=='string'||!['Manual','Automatic'].includes(e.type)||!['completed','failed'].includes(e.status)))throw new Error('Invalid backup history');
   return raw as BackupEntry[];
  }finally{await fd.close();}
 }
 function append(entry:BackupEntry){
  const work=queue.then(async()=>{
   const rows=[entry,...await read()].slice(0,50),temp=join(directory,'.backup-history-'+randomUUID()),bytes=Buffer.from(JSON.stringify(rows,null,2)+'\n');
   if(bytes.length>limit)throw new Error('Backup history capacity exceeded');
   const fd=await open(temp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
   try{await fd.writeFile(bytes);await fd.sync();}finally{await fd.close();}
   await rename(temp,join(directory,'backups.json'));
   const dir=await open(directory,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
   try{await dir.sync();}finally{await dir.close();}
  });
  queue=work.catch(()=>{});return work;
 }
 return {read,append};
}
