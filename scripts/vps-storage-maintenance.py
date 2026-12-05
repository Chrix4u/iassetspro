#!/usr/bin/env python3
"""Root-only iAssetsPro retention. Default dry-run; never removes unverified data."""
import argparse
import datetime
import fcntl
import gzip
import hashlib
import json
import os
import pathlib
import re
import shutil
import stat
import subprocess
import tempfile
import time
import urllib.request
import tarfile
import sys
# The verifier must not write bytecode into an immutable runtime release.
sys.dont_write_bytecode = True
from verify_runtime_archive import inspect_archive, digest, checksum, allowed_member

P = pathlib.Path
ROOT = P("/home/lightworld/releases")
ACTIVE = P("/home/lightworld/webapps/iassetspro")
OPS = P("/home/lightworld/services/iassetspro/ops/storage-policy")
SHARED = P("/home/lightworld/shared/iassetspro/generated-assets")
INBOX = P("/home/iassetsdeploy/incoming")
REPO = "Chrix4u/iassetspro"
LOCK = P("/run/lock/iassetspro-deploy.lock")
HEAVY = P("/run/lock/lightworld-deploy/heavy-deploy.lock")
PATTERN = re.compile(r"iassetspro-([0-9a-f]{12})-\d{8}-\d{6}")
MAX_BYTES = 2*1024**3
LOGS = P("/root/.pm2/logs")
# Production release trees are root-owned; the shared parent may belong to the trusted deploy user.
RELEASE_OWNER = 0 if os.geteuid() == 0 else os.getuid()

def free():
    s=os.statvfs("/")
    return s.f_bavail*s.f_frsize

def sha_for(path):
    if path.parent != ROOT or path.is_symlink() or path.resolve()!=path or not path.is_dir():
        raise ValueError("not a canonical release path")
    root_stat=ROOT.stat()
    if ROOT.is_symlink() or ROOT.resolve()!=ROOT or not ROOT.is_dir() or root_stat.st_mode&0o022:
        raise ValueError("release root ownership or permissions are unsafe")
    root_owner=RELEASE_OWNER
    release_stat=path.stat()
    if release_stat.st_uid!=root_owner or release_stat.st_mode&0o022:
        raise ValueError("release directory ownership or permissions are unsafe")
    m=PATTERN.fullmatch(path.name)
    f=path/"RELEASE_SHA"
    if not m or f.is_symlink() or not f.is_file():
        raise ValueError("unrecognized release")
    identity_stat=f.stat()
    if identity_stat.st_uid!=root_owner or identity_stat.st_nlink!=1 or identity_stat.st_size>128 or identity_stat.st_mode&0o022:
        raise ValueError("release identity file ownership or permissions are unsafe")
    sha=f.read_text().strip()
    if not re.fullmatch(r"[0-9a-f]{40}",sha) or not sha.startswith(m[1]):
        raise ValueError("release identity mismatch")
    return sha

def lock(path):
    fd=os.open(path,os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
    return fd

def process_reference(path):
    prefix=str(path)
    ancestors={os.getpid()}
    parent=os.getppid()
    while parent>1:
        ancestors.add(parent)
        try: parent=int(P(f"/proc/{parent}/stat").read_text().rsplit(")",1)[1].split()[1])
        except (FileNotFoundError,ProcessLookupError):break
    for proc in P("/proc").iterdir():
        if not proc.name.isdecimal() or int(proc.name) in ancestors:continue
        try:
            for name in ["cwd","root","exe",*(str(f.relative_to(proc)) for f in (proc/"fd").iterdir())]:
                try:
                    target=os.readlink(proc/name)
                    if target==prefix or target.startswith(prefix+"/") or target==prefix+" (deleted)":return True
                except (FileNotFoundError,ProcessLookupError):pass
            for name in ("cmdline","maps","environ"):
                try:
                    if prefix.encode() in (proc/name).read_bytes():return True
                except (FileNotFoundError,ProcessLookupError):pass
        except (FileNotFoundError,ProcessLookupError):pass
        except PermissionError:return True
    return False

def dependency_reference(path):
    target=str(path)
    mounts=subprocess.check_output(["findmnt","-rn","-o","TARGET"],text=True).splitlines()
    if any(m==target or m.startswith(target+"/") for m in mounts):return True
    if process_reference(path):return True
    # PM2 includes stopped process definitions. Inspect locally, never log envs.
    entries=json.loads(subprocess.check_output(["pm2","jlist"],text=True,timeout=15))
    for p in entries:
        e=p.get("pm2_env",{})
        if any(isinstance(e.get(k),str) and (e[k]==target or e[k].startswith(target+"/")) for k in ("pm_cwd","pm_exec_path")):return True
    # Do not recursively traverse other applications or their dependencies.
    for f in P("/home/lightworld/webapps").iterdir():
        if f.is_symlink():
            resolved=str(f.resolve())
            if resolved==target or resolved.startswith(target+"/"):return True
    for root in [P("/etc/systemd/system"),P("/usr/lib/systemd/system"),P("/lib/systemd/system"),P("/etc/systemd/user"),P("/root/.config/systemd/user"),P("/home/lightworld/.config/systemd/user"),P("/etc/cron.d"),P("/var/spool/cron"),P("/etc/nginx"),P("/usr/local/apps/nginx/etc"),P("/usr/local/webuzo/conf")]:
        if not root.exists():continue
        for base,dirs,files in os.walk(root,followlinks=False):
            if len(P(base).relative_to(root).parts)>=4:dirs[:]=[]
            dirs[:]=[d for d in dirs if d not in ("node_modules",".git","vendor","cache","logs")]
            for name in list(dirs):
                f=P(base)/name
                if f.is_symlink():
                    resolved=str(f.resolve())
                    if resolved==target or resolved.startswith(target+"/"):return True
                    dirs.remove(name)
            for name in files:
                f=P(base)/name
                if f.is_symlink():
                    resolved=str(f.resolve())
                    if resolved==target or resolved.startswith(target+"/"):return True
                elif f.is_file() and f.stat().st_size<=1024**2 and target.encode() in f.read_bytes():return True
    return False

def get_json(url):
    req=urllib.request.Request(url,headers={"Accept":"application/vnd.github+json","User-Agent":"iAssetsPro-storage-policy"})
    with urllib.request.urlopen(req,timeout=25) as r:return json.loads(r.read(2*1024**2))

def download(url,path,limit):
    # Only fixed public repository release asset paths; no credentials.
    if not url.startswith("https://github.com/"+REPO+"/releases/download/runtime-"):
        raise ValueError("unexpected release asset URL")
    size=0
    with urllib.request.urlopen(url,timeout=60) as r, open(path,"xb") as f:
        while True:
            block=r.read(1024**2)
            if not block:break
            size+=len(block)
            if size>limit:raise ValueError("release download limit exceeded")
            f.write(block)
    return size

def validate_recovery_report(report,sha,runtime_digest):
    if not isinstance(report,dict) or report.get("schema_version")!=1 or report.get("release_sha")!=sha or report.get("runtime_sha256")!=runtime_digest:
        raise ValueError("recovery sanitization report identity mismatch")
    source=report.get("source_sha256")
    removed=report.get("removed_members")
    removed_files=report.get("removed_files")
    if not isinstance(source,str) or not re.fullmatch(r"[0-9a-f]{64}",source) or not isinstance(removed,list) or not isinstance(removed_files,dict):
        raise ValueError("invalid recovery sanitization report")
    if removed_files:
        if set(removed)!={"./db","./db/custom.db"} or set(removed_files)!={"db/custom.db"} or source==runtime_digest:
            raise ValueError("unrecognized legacy runtime sanitization")
        meta=removed_files["db/custom.db"]
        if not isinstance(meta,dict) or type(meta.get("size")) is not int or meta["size"]<=0 or not isinstance(meta.get("sha256"),str) or not re.fullmatch(r"[0-9a-f]{64}",meta["sha256"]):
            raise ValueError("invalid legacy SQLite evidence")
    elif removed or source!=runtime_digest:
        raise ValueError("incomplete recovery sanitization report")
    return report


def recovery_package(sha,tmp):
    tag="runtime-"+sha
    api="https://api.github.com/repos/"+REPO
    release=get_json(api+"/releases/tags/"+tag)
    ref=get_json(api+"/git/ref/tags/"+tag)
    if release.get("draft") or release.get("tag_name")!=tag or ref["object"]["type"]!="commit" or ref["object"]["sha"]!=sha:
        raise ValueError("unverified durable release identity")
    name=f"iassetspro-release-{sha}.tar.gz"
    report_name=name+".sanitization.json"
    assets={x["name"]:x for x in release["assets"] if x.get("state")=="uploaded"}
    for n,limit in ((name,MAX_BYTES),(name+".sha256",512)):
        if n not in assets:raise ValueError("missing durable release asset")
        download(assets[n]["browser_download_url"],tmp/n,limit)
    expected=inspect_archive(tmp/name,tmp/(name+".sha256"),sha)
    if assets[name].get("digest")!="sha256:"+expected or assets[name+".sha256"].get("digest")!="sha256:"+digest(tmp/(name+".sha256")):
        raise ValueError("release asset digest mismatch")
    if report_name in assets:
        download(assets[report_name]["browser_download_url"],tmp/report_name,64*1024)
        if assets[report_name].get("digest")!="sha256:"+digest(tmp/report_name):
            raise ValueError("recovery report asset digest mismatch")
        report=json.loads((tmp/report_name).read_text(encoding="utf-8"))
    else:
        # New CI artifacts already pass the strict no-database verifier. A
        # no-op report keeps retention compatible with the normal deployer,
        # which publishes the runtime and checksum but no sanitizer sidecar.
        report={
            "schema_version":1,
            "release_sha":sha,
            "source_sha256":expected,
            "runtime_sha256":expected,
            "removed_members":[],
            "removed_files":{},
        }
        (tmp/report_name).write_text(json.dumps(report,sort_keys=True)+"\n",encoding="utf-8")
    validate_recovery_report(report,sha,expected)
    return tmp/name


def known_retired_generated_file(rel, release_name):
    # Only observed, regenerable host outputs. Preserve them privately before
    # retirement; never ignore unknown local files or publish these contents.
    if rel=="node_modules/@prisma/engines/schema-engine-rhel-openssl-1.0.x":return True
    # Historical maintenance invocations wrote this exact module cache.
    # Preserve its bytes in the private supplement; no other pycache is allowed.
    if re.fullmatch(r"scripts/__pycache__/verify_runtime_archive\.cpython-[0-9]{2,3}\.pyc",rel):return True
    if re.fullmatch(r"node_modules/\.cache/jiti/"+re.escape(release_name)+r"-prisma\.config\.[0-9a-f]{8}\.mjs",rel):return True
    return bool(re.fullmatch(r"\.next/server/route-cache/APP_PAGE/[0-9a-f]{64}/\$/[A-Za-z0-9_./-]+\.(?:rsc|html|meta)",rel))


def same_runtime(path,archive,current,previous,report=None,*,retired_delta=False,prepare=False):
    # No unrecognized runtime writes, uploaded files, links or local changes may
    # disappear. Only the deployed shared generated-assets link and replicated
    # private runtime configuration differ from the GitHub package.
    actual={}
    owner=path.stat().st_uid
    for base,dirs,files in os.walk(path,followlinks=False):
        for n in dirs+files:
            f=P(base)/n
            rel=str(f.relative_to(path))
            if f.is_symlink():
                if f.lstat().st_uid!=owner:raise ValueError("runtime link ownership mismatch")
                if rel=="public/generated-assets" and f.resolve()==SHARED:continue
                raise ValueError("unexpected runtime link")
            if f.is_file():
                st=f.stat()
                if st.st_uid!=owner or st.st_nlink!=1 or (st.st_mode&0o022 and not prepare):
                    raise ValueError("runtime file ownership or permissions are unsafe")
                actual[rel]=f
            elif f.is_dir():
                st=f.stat()
                if st.st_uid!=owner or (st.st_mode&0o022 and not prepare):
                    raise ValueError("runtime directory ownership or permissions are unsafe")
            else:raise ValueError("special runtime file")
    legacy_files={}
    if report is not None:
        report=validate_recovery_report(report,sha_for(path),digest(archive))
        legacy_meta=report["removed_files"].get("db/custom.db")
        legacy=actual.get("db/custom.db")
        if legacy is not None:
            db_dir=path/"db"
            if legacy_meta is None or db_dir.is_symlink() or not db_dir.is_dir() or {x.name for x in db_dir.iterdir()}!={"custom.db"}:
                raise ValueError("unverified runtime database payload")
            if legacy.stat().st_size!=legacy_meta["size"] or digest(legacy)!=legacy_meta["sha256"]:
                raise ValueError("runtime SQLite payload differs from exact CI artifact")
            actual.pop("db/custom.db")
            if retired_delta:legacy_files["db/custom.db"]=legacy
    env=actual.pop(".env",None)
    if env is None or env.stat().st_uid!=owner or env.stat().st_nlink!=1 or env.stat().st_mode&0o077:
        raise ValueError("unsafe or missing private runtime configuration")
    if not retired_delta and not any((x/".env").is_file() and not(x/".env").is_symlink() and digest(x/".env")==digest(env) for x in (current,previous)):
        raise ValueError("unique runtime configuration")
    with tarfile.open(archive,"r:gz") as t:
        for m in t:
            n=allowed_member(m)
            if not m.isfile():continue
            f=actual.pop(n,None)
            # Historical packages accidentally included this non-runtime test
            # report. Its absence is recoverable from the published artifact.
            if f is None and retired_delta and n=="playwright-report/index.html":continue
            if f is None or f.stat().st_size!=m.size:raise ValueError("runtime differs from published package")
            h=hashlib.sha256()
            with t.extractfile(m) as source:
                for block in iter(lambda:source.read(1024**2),b""):h.update(block)
            if digest(f)!=h.hexdigest():raise ValueError("runtime file modified")
    if actual:
        if not retired_delta or any(not known_retired_generated_file(n,path.name) for n in actual):
            raise ValueError("unpublished runtime files")
    if retired_delta:
        actual.update(legacy_files)
        if len(actual)>1000 or sum(f.stat().st_size for f in actual.values())>256*1024**2:
            raise ValueError("retired recovery supplement exceeds bound")
        return env,actual
    return env

def healthy():
    for url in ("http://127.0.0.1:3001/api/health","https://iassetspro.lightworldtech.com/api/health"):
        data=get_json(url)
        if data.get("status")!="healthy" or data.get("checks",{}).get("database",{}).get("status")!="healthy":
            raise ValueError("production health not verified")

def write_json(path,value):
    tmp=path.with_suffix(".tmp")
    with open(tmp,"w") as f:json.dump(value,f,indent=2)
    os.chmod(tmp,0o600)
    os.replace(tmp,path)

def record_config(env,sha):
    dst=OPS/("retired-config-"+sha+".env")
    if dst.exists():
        if dst.is_symlink() or not dst.is_file() or dst.stat().st_uid!=RELEASE_OWNER or dst.stat().st_nlink!=1 or stat.S_IMODE(dst.stat().st_mode)!=0o600 or digest(dst)!=digest(env):raise ValueError("private config archive conflict")
    else:
        fd=os.open(dst,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
        with os.fdopen(fd,"wb") as out,open(env,"rb") as source:
            shutil.copyfileobj(source,out)
            out.flush();os.fsync(out.fileno())
        os.chmod(dst,0o600)
    if dst.is_symlink() or dst.stat().st_uid!=RELEASE_OWNER or dst.stat().st_nlink!=1 or stat.S_IMODE(dst.stat().st_mode)!=0o600 or digest(dst)!=digest(env):raise ValueError("private config copy verification failed")


def record_generated_supplement(files,sha):
    if not files:return
    dst=OPS/("retired-generated-"+sha+".tar.gz")
    if dst.is_symlink():raise ValueError("unsafe private supplement path")
    if not dst.exists():
        with tempfile.NamedTemporaryFile(prefix="retired-generated-",dir=OPS,delete=False) as tmp:
            temp=P(tmp.name)
        try:
            with tarfile.open(temp,"w:gz") as t:
                for n,f in sorted(files.items()):t.add(f,arcname=n,recursive=False)
            os.chmod(temp,0o600)
            verify_generated_supplement(temp,files)
            with open(temp,"rb") as f:os.fsync(f.fileno())
            os.link(temp,dst)
        finally:
            temp.unlink(missing_ok=True)
    verify_generated_supplement(dst,files)


def verify_generated_supplement(path,files):
    st=path.lstat()
    if path.is_symlink() or not path.is_file() or st.st_uid!=RELEASE_OWNER or st.st_nlink!=1 or stat.S_IMODE(st.st_mode)!=0o600:
        raise ValueError("unsafe private supplement metadata")
    seen=set()
    with tarfile.open(path,"r:gz") as t:
        for member in t:
            name=member.name
            if name in seen or name not in files or not member.isfile():raise ValueError("private supplement member mismatch")
            seen.add(name)
            source=files[name]
            if member.size!=source.stat().st_size:raise ValueError("private supplement size mismatch")
            h=hashlib.sha256()
            with t.extractfile(member) as f:
                for block in iter(lambda:f.read(1024**2),b""):h.update(block)
            if h.hexdigest()!=digest(source):raise ValueError("private supplement digest mismatch")
    if seen!=set(files):raise ValueError("private supplement incomplete")


def normalize_inactive_permissions(path):
    # Called only under both locks after dependency, content and recovery
    # checks. Do not follow links or alter ownership or executable bits.
    for base,dirs,files in os.walk(path,followlinks=False):
        for n in dirs+files:
            f=P(base)/n;st=f.lstat()
            if stat.S_ISLNK(st.st_mode):continue
            if st.st_uid!=RELEASE_OWNER or not (stat.S_ISREG(st.st_mode) or stat.S_ISDIR(st.st_mode)) or (stat.S_ISREG(st.st_mode) and st.st_nlink!=1):
                raise ValueError("unsafe inactive permission target")
            if st.st_mode&0o022:
                flags=os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK
                if stat.S_ISDIR(st.st_mode):flags|=os.O_DIRECTORY
                fd=os.open(f,flags)
                try:
                    actual=os.fstat(fd)
                    if (actual.st_dev,actual.st_ino,actual.st_uid,actual.st_mode,actual.st_nlink)!=(st.st_dev,st.st_ino,st.st_uid,st.st_mode,st.st_nlink):
                        raise ValueError("inactive permission target changed")
                    os.fchmod(fd,stat.S_IMODE(st.st_mode)&~0o022)
                finally:os.close(fd)


def cleanup_inbox(report,args):
    if not INBOX.exists():return
    if INBOX.is_symlink() or INBOX.resolve()!=INBOX or not INBOX.is_dir():
        report["held"].append({"path":str(INBOX),"reason":"UnsafeInboxRoot"})
        return
    owner=INBOX.stat().st_uid
    for folder in sorted(INBOX.iterdir()):
        if not re.fullmatch(r"[0-9a-f]{40}",folder.name):continue
        try:
            if folder.is_symlink() or not folder.is_dir() or folder.stat().st_uid!=owner or folder.stat().st_mode&0o022:
                raise ValueError("unsafe inbox directory")
            if time.time()-folder.stat().st_mtime<7*86400:continue
            if dependency_reference(folder):raise ValueError("active inbox dependency")
            sha=folder.name
            name=f"iassetspro-release-{sha}.tar.gz"
            artifact=folder/name
            manifest=folder/(name+".sha256")
            if {x.name for x in folder.iterdir()}!={name,name+".sha256"}:
                raise ValueError("unexpected inbox contents")
            for f in (artifact,manifest):
                st=f.lstat()
                if f.is_symlink() or not f.is_file() or st.st_uid!=owner or st.st_nlink!=1 or st.st_mode&0o022:
                    raise ValueError("unsafe inbox artifact")
            with tempfile.TemporaryDirectory(prefix="inbox-check-",dir=OPS) as tmp:
                durable=recovery_package(sha,P(tmp))
                if digest(artifact)!=digest(durable) or manifest.read_bytes()!=(P(tmp)/(name+".sha256")).read_bytes():
                    raise ValueError("inbox artifact differs from permanent recovery")
            amount=artifact.stat().st_size+manifest.stat().st_size
            if args.apply:
                artifact.unlink()
                manifest.unlink()
                folder.rmdir()
            report["removed"].append({"path":str(folder),"bytes":amount,"kind":"expired-inbox","dry_run":not args.apply})
        except Exception as e:
            report["held"].append({"path":str(folder),"reason":type(e).__name__})

def main():
    parser=argparse.ArgumentParser()
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument("--apply",action="store_true")
    mode.add_argument("--prepare-retired",action="store_true",help="Verify and preserve retired local differences; normalize only inactive release permissions; never delete releases")
    mode.add_argument("--dry-run",action="store_true",help="Report safe candidates without deleting anything (the default)")
    parser.add_argument("--cutover",nargs=2,metavar=("CURRENT","PREVIOUS"))
    parser.add_argument("--lock-fd",type=int)
    args=parser.parse_args()
    if os.geteuid()!=0:raise SystemExit("root required")
    os.umask(0o077)
    held=[]
    if args.lock_fd is None:
        held=[lock(HEAVY),lock(LOCK)]
    else:
        if args.lock_fd!=9 or os.fstat(9).st_ino!=LOCK.stat().st_ino or os.fstat(9).st_dev!=LOCK.stat().st_dev:
            raise SystemExit("invalid inherited deployment lock")
        fcntl.flock(9,fcntl.LOCK_EX|fcntl.LOCK_NB)
    OPS.mkdir(parents=True,exist_ok=True,mode=0o700)
    if OPS.is_symlink() or OPS.stat().st_uid!=0 or stat.S_IMODE(OPS.stat().st_mode)!=0o700:
        raise SystemExit("unsafe protected audit directory")
    healthy()
    marker=OPS/"known-good.json"
    if args.cutover:
        if not args.apply or args.lock_fd is None:raise SystemExit("verified cutover requires inherited deployment lock")
        current,previous=map(P,args.cutover)
        sha_for(current);sha_for(previous)
        if current!=ACTIVE.resolve() or current==previous:raise SystemExit("invalid cutover")
        write_json(marker,{"current":str(current),"previous":str(previous)})
    else:
        state=json.loads(marker.read_text())
        current,previous=P(state["current"]),P(state["previous"])
        sha_for(current);sha_for(previous)
        if current!=ACTIVE.resolve() or current==previous:raise SystemExit("known-good state is stale")
    report={"time":datetime.datetime.now(datetime.timezone.utc).isoformat(),"apply":args.apply,"free_before":free(),"retained":[str(current),str(previous)],"removed":[],"held":[]}
    if args.lock_fd is not None:
        # Deployment already owns its own lock. Acquire the shared lock
        # nonblocking, avoiding lock-order deadlock with central maintenance.
        try:held.append(lock(HEAVY))
        except BlockingIOError:
            report["held"].append({"reason":"Shared maintenance/deployment lock occupied"})
            report["free_after"]=free()
            write_json(OPS/"last-apply.json",report)
            print(json.dumps(report,indent=2))
            return
    for path in sorted(ROOT.glob("iassetspro-*")):
        if path in (current,previous):continue
        try:
            sha=sha_for(path)
            if dependency_reference(path):raise ValueError("active dependency")
            # Validate downloadable permanent assets and every local runtime file.
            with tempfile.TemporaryDirectory(prefix="release-check-",dir=OPS) as d:
                archive=recovery_package(sha,P(d))
                recovery_report=json.loads((P(d)/(archive.name+".sanitization.json")).read_text(encoding="utf-8"))
                env,extras=same_runtime(path,archive,current,previous,recovery_report,retired_delta=True,prepare=args.prepare_retired or args.apply)
                if args.prepare_retired or args.apply:
                    healthy()
                    if ACTIVE.resolve()!=current or dependency_reference(path):raise ValueError("runtime dependency changed")
                    record_config(env,sha)
                    record_generated_supplement(extras,sha)
                    normalize_inactive_permissions(path)
                    env,extras=same_runtime(path,archive,current,previous,recovery_report,retired_delta=True)
                    record_config(env,sha)
                    record_generated_supplement(extras,sha)
                    fd=os.open(OPS,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
                    try:os.fsync(fd)
                    finally:os.close(fd)
                    report.setdefault("prepared",[]).append({"path":str(path),"private_supplement_files":len(extras)})
                    if args.prepare_retired:continue
                size=int(subprocess.check_output(["du","-sxB1","--",str(path)]).split()[0])
                if args.apply:
                    healthy()
                    if ACTIVE.resolve()!=current or dependency_reference(path):raise ValueError("runtime dependency changed")
                    record_config(env,sha)
                    record_generated_supplement(extras,sha)
                    shutil.rmtree(path)
                report["removed"].append({"path":str(path),"bytes":size,"dry_run":not args.apply})
        except Exception as e:
            # Do not print remote response bodies, credentials or private names.
            report["held"].append({"path":str(path),"reason":type(e).__name__})
    # Expired inbox artifacts are removable only when their exact contents
    # match a separately downloadable permanent GitHub recovery release.
    if args.prepare_retired:
        report["free_after"]=free()
        write_json(OPS/"last-prepare.json",report)
        print(json.dumps(report,indent=2))
        healthy()
        return
    cleanup_inbox(report,args)
    # Compress inactive rotated application logs, preserving contents; never
    # truncate active files or delete audit logs. No new shared logrotate job.
    for path in sorted(LOGS.glob("iassetspro-*.log")):
        if "__" not in path.name or time.time()-path.stat().st_mtime<14*86400:continue
        if path.is_symlink() or not path.is_file() or process_reference(path):continue
        dst=path.with_suffix(".log.gz")
        if dst.exists():continue
        if args.apply:
            tmp=dst.with_suffix(".gz.tmp")
            try:
                with open(tmp,"xb") as raw,gzip.GzipFile(fileobj=raw,mode="wb",mtime=0) as out,open(path,"rb") as source:shutil.copyfileobj(source,out)
                with gzip.open(tmp,"rb") as f:
                    h=hashlib.sha256()
                    for block in iter(lambda:f.read(1024**2),b""):h.update(block)
                if h.hexdigest()!=digest(path) or process_reference(path):raise ValueError("log changed")
                os.replace(tmp,dst);path.unlink()
            except Exception:
                if tmp.exists() and not tmp.is_symlink():tmp.unlink()
    report["free_after"]=free()
    write_json(OPS/("last-apply.json" if args.apply else "last-dry-run.json"),report)
    print(json.dumps(report,indent=2))
    healthy()

if __name__=="__main__":main()
