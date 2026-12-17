#!/usr/bin/python3
"""Root-only integration harness. Creates and removes only a private test cluster.
Usage: python3 scripts/verify-vendor-executor-lifecycle.py PG_BIN NONROOT_OS_USER
"""
import fcntl
import os
from pathlib import Path
import pwd
import shutil
import socket
import subprocess
import sys
import tempfile

if os.getuid() != 0 or len(sys.argv) != 3:
    raise SystemExit("Root and explicit PostgreSQL test binaries/user required")
bin_dir = Path(sys.argv[1]).resolve(strict=True)
user = pwd.getpwnam(sys.argv[2])
if user.pw_uid == 0:
    raise SystemExit("Non-root test database account required")
role = "iassetspro_gtp_license_executor"
root = Path(tempfile.mkdtemp(prefix="iap-executor-test-"))
root.chmod(0o755)
data = root / "data"
sockdir = root / "socket"
for directory in (data, sockdir):
    directory.mkdir(mode=0o700)
    os.chown(directory, user.pw_uid, user.pw_gid)
lock = root / "deploy.lock"
lock.touch(mode=0o644)
helper = root / "helper.py"
shutil.copyfile(Path(__file__).resolve().parent.parent / "ops/vendor-console/iassetspro-portal-executor.py", helper)
helper.chmod(0o644)
# Override fixed production endpoints only inside the isolated harness process.
pg = [str(bin_dir / "psql"), "-X", "-w", "-A", "-t", "-v", "ON_ERROR_STOP=1",
      "-h", str(sockdir), "-p", "55479", "-d", "postgres"]
loader = (
    "import runpy,sys; m=runpy.run_path(" + repr(str(helper)) + "); "
    "g=m['serve'].__globals__; "
    "g.update(PG=" + repr(pg) + ",DEPLOY_LOCK=" + repr(str(lock)) +
    ",LEASE_LOCK=" + repr(str(sockdir / "lease.lock")) + "); "
    "m[sys.argv[1]]()"
)
def demote():
    os.setgroups([])
    os.setgid(user.pw_gid)
    os.setuid(user.pw_uid)
def pgcmd(args, **kw):
    return subprocess.run(args, preexec_fn=demote, check=True, text=True,
                          env={"PATH": "/usr/bin:/bin", "LANG": "C"}, **kw)
def sql(q):
    return pgcmd(pg + ["-c", q], stdout=subprocess.PIPE).stdout.strip()
def state(expected):
    assert sql("SELECT rolcanlogin FROM pg_roles WHERE rolname='" + role + "'") == expected
def connect():
    parent, child = socket.socketpair()
    proc = subprocess.Popen([sys.executable, "-I", "-B", "-c", loader, "serve"],
                            stdin=child, stdout=child, stderr=subprocess.PIPE, preexec_fn=demote)
    child.close()
    parent.settimeout(20)
    return parent, proc
def request(s, cmd, expected):
    s.sendall(cmd)
    with s.makefile("rb") as reader:
        assert reader.readline(16) == expected
def recover():
    pgcmd([sys.executable, "-I", "-B", "-c", loader, "recover"])
started = False
try:
    pgcmd([str(bin_dir / "initdb"), "-D", str(data), "-A", "trust", "--no-locale"], stdout=subprocess.DEVNULL)
    pgcmd([str(bin_dir / "pg_ctl"), "-D", str(data), "-l", str(data / "server.log"),
           "-o", "-k " + str(sockdir) + " -h '' -p 55479", "-w", "start"], stdout=subprocess.DEVNULL)
    started = True
    sql("CREATE ROLE " + role + " NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS")
    state("f")
    # No deployment lock: controller must refuse without changing role.
    s,p = connect()
    s.sendall(b"OPEN\n")
    assert s.recv(16) == b""
    s.close()
    assert p.wait(timeout=20) != 0
    state("f")
    print("PASS refuses open without deployment lock", flush=True)
    with lock.open("r") as fd:
        fcntl.flock(fd, fcntl.LOCK_EX)
        s,p=connect()
        request(s,b"OPEN\n",b"OPEN\n")
        state("t")
        recover()
        state("t")
        request(s,b"CLOSE\n",b"CLOSED\n")
        s.close()
        assert p.wait(timeout=20)==0
        state("f")
        print("PASS normal lease and independent recovery defers under lock", flush=True)
        s,p=connect()
        request(s,b"OPEN\n",b"OPEN\n")
        state("t")
        s.close()
        assert p.wait(timeout=20)==0
        state("f")
        print("PASS client exit closes executor", flush=True)
        s,p=connect()
        request(s,b"OPEN\n",b"OPEN\n")
        state("t")
        p.kill()
        p.wait(timeout=20)
        s.close()
        state("t")
        recover()
        state("t")
    recover()
    state("f")
    print("PASS forced controller termination recovered without a new request", flush=True)
    # PostgreSQL session survives NOLOGIN unless the controller terminates it.
    sql("ALTER ROLE " + role + " LOGIN")
    proc=subprocess.Popen(pg+["-U",role,"-c","SELECT pg_sleep(60)"],preexec_fn=demote,
                          stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    import time
    for _ in range(40):
        if sql("SELECT count(*) FROM pg_stat_activity WHERE usename='"+role+"'")=="1":
            break
        time.sleep(.1)
    else:
        raise RuntimeError("Test executor session failed to start")
    recover()
    state("f")
    assert sql("SELECT count(*) FROM pg_stat_activity WHERE usename='"+role+"'")=="0"
    assert proc.wait(timeout=20)!=0
    print("PASS recovery terminates residual executor sessions", flush=True)
finally:
    if started:
        pgcmd([str(bin_dir / "pg_ctl"), "-D", str(data), "-m", "immediate", "-w", "stop"],
              stdout=subprocess.DEVNULL)
    shutil.rmtree(root)
