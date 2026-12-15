#!/usr/bin/python3
"""Bounded online GTP database snapshot; never changes data, grants or services.
Local recovery evidence only. Does not claim off-host or full restore acceptance.
"""
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import shutil
import stat
import subprocess
import sys

ROOT = Path('/var/lib/iassetspro-customers/gtp/commissioning-backups/rolling-local')
RUNTIME = Path('/opt/iassetspro-customers/gtp')
LOCK = Path('/run/lock/iassetspro-deploy.lock')
PG = Path('/usr/local/apps/pgsql18/bin')
SOCKET = '/var/lib/iassetspro-customers/gtp/postgres'
ROLE = 'iap-9bad28e41d56ae4e19a8'
DB = 'iassetspro_customer_gtp'
SERVICE = 'iassetspro-customer-gtp'
LIMIT = 256 * 1024**2
TOTAL = 2 * 1024**3
RESERVE = 10 * 1024**3
MAX_RECORDS = 30
ENV = {'PATH': '/usr/bin:/bin', 'LANG': 'C', 'LC_ALL': 'C', 'HOME': '/'}
ID = re.compile(r'[0-9]{8}T[0-9]{6}Z')
SHA = re.compile(r'[a-f0-9]{40}')

def private_dir(path):
    s = path.lstat()
    if path.resolve() != path or not stat.S_ISDIR(s.st_mode) or s.st_uid != 0 or stat.S_IMODE(s.st_mode) != 0o700:
        raise ValueError('Expected canonical private backup directory')

def private_file(path):
    s = path.lstat()
    if not stat.S_ISREG(s.st_mode) or s.st_uid != 0 or stat.S_IMODE(s.st_mode) != 0o600 or s.st_nlink != 1:
        raise ValueError('Unexpected backup file metadata')
    return s

def capacity(root, free):
    private_dir(root)
    used = 0
    records = list(root.iterdir())
    for record in records:
        if not ID.fullmatch(re.sub(r'^\.partial-', '', record.name)):
            raise ValueError('Unexpected local backup entry')
        private_dir(record)
        for f in record.iterdir():
            if f.name not in {'database.dump','database.toc','receipt.json'}:
                raise ValueError('Unexpected backup object')
            used += private_file(f).st_size
    if len(records) >= MAX_RECORDS or used + LIMIT + 2*1024**2 > TOTAL or free < RESERVE + LIMIT + 2*1024**2:
        raise ValueError('Local backup capacity requires retention review')
    return used

def release():
    p = (RUNTIME/'current').resolve(strict=True)
    if p.parent != RUNTIME/'releases' or not SHA.fullmatch(p.name):
        raise ValueError('Unexpected customer runtime target')
    f = p/'RELEASE_SHA'
    s = f.lstat()
    if f.resolve() != f or s.st_uid != 0 or not stat.S_ISREG(s.st_mode) or s.st_mode & 0o022 or s.st_nlink != 1 or s.st_size > 128 or f.read_text().strip() != p.name:
        raise ValueError('Release marker mismatch')
    return p.name

def command(args, timeout=20):
    return subprocess.run(args, env=ENV, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True, timeout=timeout).stdout.decode('utf8').strip()

def peer(program, args):
    return ['/usr/sbin/runuser','-u',ROLE,'--','/usr/bin/env','-i','PATH=/usr/bin:/bin','LANG=C','LC_ALL=C',str(PG/program),*args]

def limit_output(limit):
    resource.setrlimit(resource.RLIMIT_FSIZE,(limit,limit))

def capture_file(path,args,timeout,limit=LIMIT):
    fd=os.open(str(path),os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    try:
        subprocess.run(args,env=ENV,stdin=subprocess.DEVNULL,stdout=fd,stderr=subprocess.DEVNULL,timeout=timeout,check=True,preexec_fn=lambda:limit_output(limit))
        os.fsync(fd)
    finally:
        os.close(fd)
    if not private_file(path).st_size:
        raise ValueError('Empty backup artifact')

def digest(path):
    before=private_file(path)
    h=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):
            h.update(chunk)
    after=private_file(path)
    if (before.st_size,before.st_mtime_ns,before.st_ino)!=(after.st_size,after.st_mtime_ns,after.st_ino):
        raise ValueError('Backup changed during inspection')
    return h.hexdigest(),after.st_size

def sync_dir(path):
    fd=os.open(str(path),os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try: os.fsync(fd)
    finally: os.close(fd)

def main():
    if os.getuid()!=0 or len(sys.argv)!=1:
        raise ValueError('Root scheduled backup invocation required')
    os.umask(0o077)
    fd=os.open(str(LOCK),os.O_RDWR|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or s.st_nlink!=1 or s.st_mode&0o022:
            raise ValueError('Deployment lock not trusted')
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        capacity(ROOT,shutil.disk_usage(ROOT).free)
        sha=release()
        if command(['/usr/bin/systemctl','is-active',SERVICE])!='active':
            raise ValueError('Customer service not active')
        if Path(SOCKET).resolve()!=Path(SOCKET) or not Path(SOCKET).is_dir():
            raise ValueError('Unexpected database socket')
        conn=['-w','-h',SOCKET,'-p','55441','-d',DB]
        identity=command(peer('psql',['-X','-At','-v','ON_ERROR_STOP=1',*conn,'-c',"SELECT current_database() || '|' || current_user"]))
        if identity != DB+'|'+ROLE:
            raise ValueError('Database identity mismatch')
        started=dt.datetime.now(dt.timezone.utc)
        name=started.strftime('%Y%m%dT%H%M%SZ')
        work=ROOT/('.partial-'+name)
        dest=ROOT/name
        if dest.exists() or dest.is_symlink(): raise ValueError('Backup already exists')
        work.mkdir(mode=0o700)
        capture_file(work/'database.dump',peer('pg_dump',[*conn,'-Fc','--lock-wait-timeout=5s']),180)
        capture_file(work/'database.toc',[str(PG/'pg_restore'),'-l',str(work/'database.dump')],30,1024**2)
        h,size=digest(work/'database.dump')
        toc_hash,toc_size=digest(work/'database.toc')
        if release()!=sha or command(['/usr/bin/systemctl','is-active',SERVICE])!='active':
            raise ValueError('Customer state changed during capture')
        receipt={'version':1,'kind':'local_online_database_backup_catalog_verified','customerId':'gtp','database':DB,'releaseSha':sha,'capturedAt':started.isoformat(),'verifiedAt':dt.datetime.now(dt.timezone.utc).isoformat(),'sha256':h,'bytes':size,'catalogSha256':toc_hash,'catalogBytes':toc_size,'restoreVerified':False,'offHostVerified':False}
        with (work/'receipt.json').open('x') as f:
            json.dump(receipt,f,indent=2);f.write('\n');f.flush();os.fsync(f.fileno())
        sync_dir(work)
        work.rename(dest);sync_dir(ROOT)
        print(json.dumps(receipt))
    finally:
        os.close(fd)

if __name__=='__main__':
    try: main()
    except Exception:
        print('GTP local backup refused or incomplete; inspect private state and retention capacity.',file=sys.stderr)
        sys.exit(1)
