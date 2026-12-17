import {closeSync,constants,existsSync,fsyncSync,openSync,unlinkSync,writeFileSync} from 'node:fs';
import {createConnection,type Socket} from 'node:net';
import {once} from 'node:events';
import {privateDirectory,privateRead} from './customer-commissioning-inputs';

const root='/var/lib/iassetspro-gtp-executor-window';
const marker=root+'/recovery-required';
const endpoint='/run/iassetspro-gtp-executor.sock';
function syncDirectory(){
 const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{fsyncSync(fd);}finally{closeSync(fd);}
}
function exchange(socket:Socket,command:string,expected:string){
 return new Promise<void>((resolve,reject)=>{
  let reply='';
  const finish=(error?:Error)=>{
   clearTimeout(timer);
   socket.off('data',data);socket.off('error',failed);socket.off('close',closed);
   if(error)reject(error);else resolve();
  };
  const failed=()=>finish(Error('Executor control transport failed'));
  const closed=()=>finish(Error('Executor control closed without acknowledgment'));
  const data=(chunk:Buffer)=>{
   reply+=chunk.toString('utf8');
   if(reply===expected)finish();
   else if(!expected.startsWith(reply))finish(Error('Unexpected executor acknowledgment'));
  };
  const timer=setTimeout(()=>{finish(Error('Executor control timeout'));socket.destroy();},60000);
  socket.on('data',data);socket.once('error',failed);socket.once('close',closed);
  socket.write(command);
 });
}

/** Root-only receipt of the recovery obligation. DB administration remains in
 * the socket-activated OS administrator process; no admin DSN is passed here.
 * The controller independently closes any previous window before opening. */
export function executorWindow(){
 let socket:Socket|undefined,confirmed=false;
 return {
  async record(){
   privateDirectory(root);
   if(existsSync(marker)){
    if(privateRead(marker,128).toString('utf8')!=='GTP EXECUTOR CLOSURE REQUIRED\n')throw Error('Invalid recovery obligation');
   }else{
    const fd=openSync(marker,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
    try{writeFileSync(fd,'GTP EXECUTOR CLOSURE REQUIRED\n');fsyncSync(fd);}finally{closeSync(fd);}
   }
   syncDirectory();
  },
  async open(){
   socket=createConnection(endpoint);
   socket.on('error',()=>{}); // transport errors are handled by each exchange
   try{
    await once(socket,'connect');
    await exchange(socket,'OPEN\n','OPEN\n');
   }catch(error){socket.destroy();throw error;}
  },
  async close(){
   if(!socket||socket.destroyed)throw Error('Executor recovery timer must verify closure');
   try{await exchange(socket,'CLOSE\n','CLOSED\n');confirmed=true;}
   finally{socket.destroy();}
  },
  async verifyClosed(){if(!confirmed)throw Error('Executor closure not acknowledged');},
  async clear(){unlinkSync(marker);syncDirectory();}
 };
}
