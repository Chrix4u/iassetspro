#!/usr/bin/python3
"""Independent read-only integrity and archive decode check. Not a database restore."""
import datetime as dt
import fcntl
import json
import os
import re
import stat
import subprocess
import sys
from pathlib import Path
import capture

MAX_AGE=dt.timedelta(hours=30)
MAX_FUTURE=dt.timedelta(minutes=5)
FIELDS={'version','kind','customerId','database','releaseSha','capturedAt','verifiedAt','sha256','bytes','catalogSha256','catalogBytes','restoreVerified','offHostVerified'}
HEX=re.compile(r'[a-f0-9]{64}')
def timestamp(s):
    if not isinstance(s,str):
        raise ValueError('Invalid backup timestamp')
    value=dt.datetime.fromisoformat(s)
    if value.utcoffset()!=dt.timedelta(0):
        raise ValueError('UTC timestamp required')
    return value

def select_latest(root):
    capture.private_dir(root)
    records=[]
    for p in root.iterdir():
        if p.name.startswith('.partial-'):
            raise ValueError('Incomplete backup requires operator review')
        if not capture.ID.fullmatch(p.name):
            raise ValueError('Unexpected backup object')
        capture.private_dir(p)
        records.append(p)
        if len(records)>capture.MAX_RECORDS:
            raise ValueError('Backup inventory exceeds bound')
    if not records:
        raise ValueError('No complete backup')
    return max(records,key=lambda p:p.name)

def verify_record(p,now,decode):
    capture.private_dir(p)
    if {x.name for x in p.iterdir()}!={'database.dump','database.toc','receipt.json'}:
        raise ValueError('Incomplete record')
    rf=p/'receipt.json'
    if capture.private_file(rf).st_size>8192:
        raise ValueError('Oversized receipt')
    r=json.loads(rf.read_text())
    if not isinstance(r,dict) or set(r)!=FIELDS or type(r['version']) is not int or r['version']!=1 or r['kind']!='local_online_database_backup_catalog_verified' or r['customerId']!='gtp' or r['database']!=capture.DB:
        raise ValueError('Unexpected receipt identity')
    if not isinstance(r['releaseSha'],str) or not capture.SHA.fullmatch(r['releaseSha']):
        raise ValueError('Invalid recorded release')
    if r['restoreVerified'] is not False or r['offHostVerified'] is not False:
        raise ValueError('Unexpected capture assertion')
    started=timestamp(r['capturedAt']); completed=timestamp(r['verifiedAt'])
    if started.strftime('%Y%m%dT%H%M%SZ')!=p.name or completed<started or completed-started>dt.timedelta(minutes=10) or completed>now+MAX_FUTURE or now-started>MAX_AGE:
        raise ValueError('Stale or inconsistent capture time')
    for name,key,sizekey,limit in [('database.dump','sha256','bytes',capture.LIMIT),('database.toc','catalogSha256','catalogBytes',1024**2)]:
        n=r[sizekey];h=r[key]
        if type(n) is not int or not 0<n<=limit or not isinstance(h,str) or not HEX.fullmatch(h) or capture.private_file(p/name).st_size!=n:
            raise ValueError('Invalid artifact bounds')
        if capture.digest(p/name)!=(h,n):
            raise ValueError('Artifact digest mismatch')
    decode(p/'database.dump')
    if capture.digest(p/'database.dump')!=(r['sha256'],r['bytes']):
        raise ValueError('Archive changed during decode')
    return {'status':'local_archive_decode_verified','customerId':'gtp','record':p.name,'releaseSha':r['releaseSha'],'capturedAt':r['capturedAt'],'verifiedAt':now.isoformat(),'archiveBytes':r['bytes'],'restoreVerified':False,'offHostVerified':False}

def decode(path):
    # No connection options, no SQL execution and no generated SQL retained.
    subprocess.run([str(capture.PG/'pg_restore'),'--exit-on-error','--file=/dev/null',str(path)],env=capture.ENV,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=120,check=True)

def main():
    if os.geteuid()!=0 or len(sys.argv)!=1:
        raise ValueError('Root scheduled verifier required')
    fd=os.open(str(capture.LOCK),os.O_RDWR|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or s.st_nlink!=1 or s.st_mode&0o022:
            raise ValueError('Untrusted deployment lock')
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        now=dt.datetime.now(dt.timezone.utc)
        print(json.dumps(verify_record(select_latest(capture.ROOT),now,decode)))
    finally:
        os.close(fd)

if __name__=='__main__':
    try: main()
    except Exception:
        print('GTP local backup independent verification failed; inspect capture freshness, integrity and lock.',file=sys.stderr)
        sys.exit(1)
