#!/usr/bin/python3
"""Fixed GTP role controller. Runs as the dedicated PostgreSQL OS administrator.
Only the root dispatch socket or the independent locked recovery timer calls it.
No SQL, role, database, paths or credentials are accepted from a client.
"""
import fcntl
import os
import socket
import stat
import struct
import subprocess
import sys

DEPLOY_LOCK = "/run/lock/iassetspro-deploy.lock"
LEASE_LOCK = "/var/lib/iassetspro-gtp-executor-control/lease.lock"
ROLE = "iassetspro_gtp_license_executor"
PG = ["/usr/local/apps/pgsql18/bin/psql", "-X", "-w", "-A", "-t", "-v", "ON_ERROR_STOP=1",
      "-h", "/var/lib/iassetspro-customers/gtp/postgres", "-p", "55441", "-d", "postgres"]
ENV = {"PATH": "/usr/bin:/bin", "LANG": "C", "PGCONNECT_TIMEOUT": "4",
       "PGOPTIONS": "-c statement_timeout=10000"}

def sql(query):
    return subprocess.run(PG + ["-c", query], env=ENV, check=True, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=15).stdout.strip()

def is_closed():
    return sql("SELECT NOT rolcanlogin AND NOT EXISTS (SELECT 1 FROM pg_stat_activity WHERE usename='" +
               ROLE + "') FROM pg_roles WHERE rolname='" + ROLE + "'") == "t"

def closed():
    if is_closed():
        return
    # Commit NOLOGIN first; revocation does not disconnect existing sessions.
    sql("ALTER ROLE " + ROLE + " NOLOGIN")
    sql("SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity WHERE usename='" + ROLE + "'")
    if not is_closed():
        raise RuntimeError("Executor closure not verified")

def opened():
    if sql("SELECT NOT (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) "
           "AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid) "
           "FROM pg_roles r WHERE rolname='" + ROLE + "'") != "t":
        raise RuntimeError("Restricted idle executor required")
    sql("ALTER ROLE " + ROLE + " LOGIN")

def deploy_fd():
    fd = os.open(DEPLOY_LOCK, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    s = os.fstat(fd)
    if not stat.S_ISREG(s.st_mode) or s.st_uid != 0 or s.st_mode & 0o022 or s.st_nlink != 1:
        os.close(fd)
        raise RuntimeError("Untrusted deployment lock")
    return fd

def lease_fd():
    fd = os.open(LEASE_LOCK, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    s = os.fstat(fd)
    if not stat.S_ISREG(s.st_mode) or s.st_uid != os.getuid() or s.st_mode & 0o077 or s.st_nlink != 1:
        os.close(fd)
        raise RuntimeError("Untrusted executor lease")
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return fd
    except BaseException:
        os.close(fd)
        raise

def recover():
    fd = deploy_fd()
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return  # An active deployment or dispatch owns the fence.
        try:
            lease = lease_fd()
        except BlockingIOError:
            return  # Socket cleanup is still running; the timer retries.
        try:
            closed()
        finally:
            os.close(lease)
    finally:
        os.close(fd)

def serve():
    with socket.socket(fileno=0) as sock:
        _, uid, _ = struct.unpack("3i", sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
        if uid != 0:
            raise RuntimeError("Root dispatch peer required")
        sock.settimeout(200)
        with sock.makefile("rb") as stream:
            if stream.readline(16) != b"OPEN\n":
                raise RuntimeError("Invalid executor protocol")
            fd = deploy_fd()
            try:
                try:
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    pass
                else:
                    raise RuntimeError("Dispatch must hold deployment lock")
                lease = lease_fd()
                try:
                    try:
                        closed()  # Recover any interrupted predecessor before opening.
                        opened()
                        sock.sendall(b"OPEN\n")
                        requested = stream.readline(16)
                    finally:
                        closed()
                    if requested == b"CLOSE\n":
                        sock.sendall(b"CLOSED\n")
                finally:
                    os.close(lease)
            finally:
                os.close(fd)

if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--serve"]:
            serve()
        elif sys.argv[1:] == ["--recover"]:
            recover()
        else:
            raise RuntimeError("Explicit executor mode required")
    except Exception:
        print("GTP executor control failed; inspect service and recovery state", file=sys.stderr)
        sys.exit(1)
