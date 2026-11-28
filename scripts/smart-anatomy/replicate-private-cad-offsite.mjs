#!/usr/bin/env node
/**
 * Operator-only CAD snapshot replication and full bounded restore verification.
 * No repository creation, data transfer, or destructive action on import or
 * default invocation. Run only against an explicitly authorized off-host SFTP
 * repository. Never commit the destination or password file to GitHub.
 */
import {spawnSync} from 'node:child_process';
import {lstatSync,realpathSync,readFileSync,mkdtempSync,rmSync,statfsSync} from 'node:fs';
import {isAbsolute,resolve,join,sep} from 'node:path';
import {hostname} from 'node:os';
import {pathToFileURL} from 'node:url';

const hash64=/^[a-f0-9]{64}$/i;
const cadRoot='/var/lib/iassetspro/private-cad';
const localRepo='/var/backups/lightworld/iassetspro-cad-restic';
const localPassword='/etc/lightworld/iassetspro-cad/restic-password';

export function validateRemoteRepository(value,localHost=hostname()){
  // Use an initialized restic SFTP repository with SSH host key verification.
  // Reject passwords in URLs, local paths, loopback, arbitrary shell syntax,
  // whitespace and unsupported backends. This does not prove physical separation.
  const match=/^sftp:([A-Za-z0-9_.-]+)@([A-Za-z0-9.-]+):(\/[A-Za-z0-9_./-]+)$/.exec(value);
  if(!match)throw new Error('Expected authorized sftp:user@remote-host:/absolute/repository (no URL credentials)');
  const host=match[2].toLowerCase().replace(/\.$/,'');
  if(!host||host===localHost.toLowerCase().replace(/\.$/,'')||host==='localhost'||host.endsWith('.localhost')||/^127\./.test(host)||host==='0.0.0.0'||host==='vps.lightworldtech.com')
    throw new Error('Offsite repository must not point to this VPS or loopback');
  if(resolve(match[3])!==match[3]||match[3]==='/')throw new Error('Use a dedicated normalized remote repository directory');
  return true;
}
export function validateSnapshot(snapshot,id,mode){
  if(!hash64.test(id)||snapshot?.id!==id||!Array.isArray(snapshot.paths)||snapshot.paths.length!==1||!Array.isArray(snapshot.tags))
    throw new Error('Select one exact source snapshot with complete metadata');
  const source=snapshot.paths[0];
  if(mode==='cad'){
    if(source!==cadRoot||!snapshot.tags.includes('iassetspro-private-cad'))
      throw new Error('Snapshot is not the dedicated private CAD backup');
  }else if(mode==='drill'){
    if(!/^\/var\/lib\/iassetspro\/restore-drill\.[A-Za-z0-9]+\/source$/.test(source)||
      !snapshot.tags.some(tag=>/^iassetspro-cad-restore-drill-\d{8}-\d{6}$/.test(tag)))
      throw new Error('Snapshot is not an existing synthetic CAD restore drill');
  }else throw new Error('Specify cad or drill mode explicitly');
  if(typeof snapshot.tree!=='string'||!hash64.test(snapshot.tree)||!Number.isFinite(Date.parse(snapshot.time)))
    throw new Error('Source snapshot tree/time metadata is invalid');
  return true;
}
export function findReplica(snapshots,source){
  const matches=snapshots.filter(item=>
    (item.id===source.id||item.original===source.id)&&item.tree===source.tree&&
    item.time===source.time&&JSON.stringify(item.paths)===JSON.stringify(source.paths)&&
    JSON.stringify([...(item.tags||[])].sort())===JSON.stringify([...source.tags].sort())&&hash64.test(item.id));
  if(matches.length!==1)throw new Error('Could not identify exactly one destination replica of the selected source snapshot');
  return matches[0];
}
function privatePath(file,kind){
  if(typeof file!=='string'||!isAbsolute(file)||resolve(file)!==file||realpathSync(file)!==file)
    throw new Error('Use an absolute non-symlink '+kind+' path');
  const stat=lstatSync(file);
  if((kind==='directory'?!stat.isDirectory():!stat.isFile()||stat.nlink!==1)||
    (stat.mode&0o077)!==0||(typeof process.getuid==='function'&&stat.uid!==process.getuid()))
    throw new Error(kind+' must be owned by the operator, owner-only and non-symlink');
  return stat;
}
function configFile(file,label){
  const stat=privatePath(file,'file');
  if(stat.size<1||stat.size>4096)throw new Error(label+' must be a small owner-only file');
  return readFileSync(file,'utf8').trim();
}
function run(args,label,parse=false){
  // Ignore inherited RESTIC_* overrides; explicit source/destination files
  // are the only repository/password configuration. SSH uses the operator's
  // normal strict host-key-verified authentication configuration.
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('RESTIC_')));
  const p=spawnSync('restic',['--no-cache',...args],{env,encoding:'utf8',maxBuffer:32*1024*1024});
  if(p.error||p.status!==0)throw new Error(label+' failed; inspect authorized local restic/SSH logs without publishing credentials');
  if(!parse)return null;
  try{return JSON.parse(p.stdout);}catch{throw new Error(label+' returned invalid JSON');}
}
function parseArgs(args){
  const options={apply:false};
  for(let i=0;i<args.length;i++){
    const arg=args[i];
    if(arg==='--apply'){if(options.apply)throw new Error('Repeated --apply');options.apply=true;continue;}
    const key=({'--snapshot':'snapshot','--mode':'mode','--destination-repository-file':'repositoryFile','--destination-password-file':'passwordFile','--restore-scratch':'scratch','--max-restore-bytes':'maxBytes'})[arg];
    if(!key||options[key]!==undefined||!args[i+1]||args[i+1].startsWith('--'))throw new Error('Unknown, repeated or missing argument');
    options[key]=args[++i];
  }
  if(!hash64.test(options.snapshot||'')||!['drill','cad'].includes(options.mode)||
    !options.repositoryFile||!options.passwordFile||!options.scratch)throw new Error('Required: --snapshot FULL_ID --mode drill|cad --destination-repository-file FILE --destination-password-file FILE --restore-scratch DIR; --apply explicitly authorizes transfer');
  const size=Number(options.maxBytes||256*1024*1024);
  if(!Number.isSafeInteger(size)||size<1||size>25*1024*1024*1024)throw new Error('Invalid restore size cap (maximum 25 GiB)');
  return {...options,maxBytes:size};
}
export function main(args){
  const opts=parseArgs(args);
  const destination=configFile(opts.repositoryFile,'Remote repository');
  const destPassword=configFile(opts.passwordFile,'Remote password');
  const sourcePassword=configFile(localPassword,'Local password');
  validateRemoteRepository(destination);
  if(destPassword.length<16||destPassword===sourcePassword)throw new Error('Use a separate strong destination encryption password');
  privatePath(opts.scratch,'directory');
  if([cadRoot,localRepo,'/home/lightworld/webapps','/home/lightworld/releases'].some(root=>opts.scratch===root||opts.scratch.startsWith(root+sep)))
    throw new Error('Restore scratch must be separate from live source, backup and releases');
  const sourceArgs=['-r',localRepo,'--password-file',localPassword];
  const destinationArgs=['--repository-file',opts.repositoryFile,'--password-file',opts.passwordFile];
  const sourceSnapshots=run([...sourceArgs,'snapshots','--json'],'Read local snapshot metadata',true);
  const source=sourceSnapshots.find(item=>item.id===opts.snapshot);
  validateSnapshot(source,opts.snapshot,opts.mode);
  const stats=run([...sourceArgs,'stats','--mode','restore-size','--json',source.id],'Measure selected snapshot',true);
  if(!Number.isSafeInteger(stats.total_size)||stats.total_size<=0||stats.total_size>opts.maxBytes)
    throw new Error('Selected snapshot is empty or exceeds the authorized restore size cap; use the nonempty synthetic drill first');
  const fs=statfsSync(opts.scratch);
  if(fs.bavail*fs.bsize<stats.total_size+64*1024*1024)throw new Error('Insufficient restore scratch capacity');
  if(!opts.apply){
    console.log(JSON.stringify({status:'preflight-only',snapshot:source.id,mode:opts.mode,restoreBytes:stats.total_size,offsiteVerified:false,transferPerformed:false}));
    return;
  }
  const local=run([...sourceArgs,'cat','config'],'Read local repository identity',true);
  const remote=run([...destinationArgs,'cat','config'],'Connect to initialized remote repository',true);
  if(typeof local.id!=='string'||typeof remote.id!=='string'||local.id===remote.id)throw new Error('Source and destination repository identities must differ');
  run([...destinationArgs,'copy','--from-repo',localRepo,'--from-password-file',localPassword,source.id],'Replicate selected encrypted snapshot');
  const replica=findReplica(run([...destinationArgs,'snapshots','--json'],'Read destination snapshot metadata',true),source);
  const remoteStats=run([...destinationArgs,'stats','--mode','restore-size','--json',replica.id],'Measure destination snapshot',true);
  if(remoteStats.total_size!==stats.total_size||remoteStats.total_file_count!==stats.total_file_count)
    throw new Error('Remote restore size/file count differs from local snapshot');
  const scratch=mkdtempSync(join(opts.scratch,'cad-replica-restore-'));
  try{
    run([...destinationArgs,'restore',replica.id,'--target',scratch,'--verify'],'Restore and verify destination snapshot bytes');
    console.log(JSON.stringify({status:'restored-and-verified',mode:opts.mode,sourceSnapshot:source.id,destinationSnapshot:replica.id,restoreBytes:stats.total_size,files:stats.total_file_count,verifiedAt:new Date().toISOString(),remoteRepositoryDistinct:true,physicalOffsiteLocationOperatorConfirmed:false}));
  }finally{
    // Only this fresh mkdtemp directory is removed; never a live source or repository.
    rmSync(scratch,{recursive:true,force:true});
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{main(process.argv.slice(2));}catch(error){console.error('[CAD offsite recovery] '+(error instanceof Error?error.message:'Verification failed'));process.exitCode=1;}
}
