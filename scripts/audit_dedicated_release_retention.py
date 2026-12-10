#!/usr/bin/env python3
"""Read-only dedicated iAssetsPro release inventory; never authorizes deletion."""
import argparse
import fcntl
import hashlib
import json
import os
import pathlib
import re
import stat
import subprocess

SHA = re.compile(r"[0-9a-f]{40}")
TARGETS = {
    "vendor": ("/opt/iassetspro-vendor-console", "iassetspro-vendor-console", "scripts/vendor-console.js"),
    "gtp": ("/opt/iassetspro-customers/gtp", "iassetspro-customer-gtp", "server.js"),
}

def canonical_directory(path, owner):
    s = path.lstat()
    if not stat.S_ISDIR(s.st_mode) or s.st_uid != owner or s.st_mode & 0o022 or path.resolve(strict=True) != path:
        raise ValueError("Untrusted release directory")

def safe_file(path, owner):
    s = path.lstat()
    if not stat.S_ISREG(s.st_mode) or s.st_uid != owner or s.st_nlink != 1 or s.st_mode & 0o022 or path.resolve(strict=True) != path:
        raise ValueError("Untrusted release file")
    return s

def identity(path, entrypoint, owner):
    canonical_directory(path, owner)
    if not SHA.fullmatch(path.name):
        raise ValueError("Unrecognized release name")
    marker = path / "RELEASE_SHA"
    if safe_file(marker, owner).st_size > 128 or marker.read_text().strip() != path.name:
        raise ValueError("Release identity mismatch")
    if not safe_file(path / entrypoint, owner).st_size:
        raise ValueError("Missing runtime entrypoint")
    return path.name

def inventory(base, entrypoint, active, rollback, process_cwd, measure, owner=0):
    if not SHA.fullmatch(active) or not SHA.fullmatch(rollback) or active == rollback:
        raise ValueError("Distinct reviewed current and rollback revisions required")
    base = pathlib.Path(base)
    root = base / "releases"
    canonical_directory(base, owner)
    canonical_directory(root, owner)
    current = base / "current"
    if not current.is_symlink() or current.lstat().st_uid != owner or current.resolve(strict=True) != root / active:
        raise ValueError("Active release link differs")
    if pathlib.Path(process_cwd) != root / active:
        raise ValueError("Running main process is not in the active release")
    identity(root / active, entrypoint, owner)
    identity(root / rollback, entrypoint, owner)
    releases, exceptions = [], []
    for p in sorted(root.iterdir()):
        try:
            sha = identity(p, entrypoint, owner)
        except (ValueError, OSError, UnicodeError):
            exceptions.append({"name": p.name, "status": "unrecognized_hold"})
            continue
        size = measure(p)
        if type(size) is not int or size < 0:
            raise ValueError("Invalid allocated size")
        role = "active" if sha == active else "retained_rollback" if sha == rollback else "retired_review_required"
        releases.append({"revision": sha, "role": role, "allocatedBytes": size})
    retired = [r for r in releases if r["role"] == "retired_review_required"]
    body = {"version": 1, "root": str(root), "active": active, "rollback": rollback,
            "releases": releases, "exceptions": exceptions,
            "retiredReviewBytes": sum(r["allocatedBytes"] for r in retired),
            "status": "review_required" if retired or exceptions else "two_release_inventory",
            "deletionAuthorized": False}
    return {**body, "inventoryDigest": hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()}

def run(*args):
    return subprocess.check_output(args, text=True, timeout=30, env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C"}).strip()

def measure(path):
    return int(run("/usr/bin/du", "-skx", "--", str(path)).split()[0]) * 1024

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=TARGETS)
    parser.add_argument("active")
    parser.add_argument("rollback")
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.error("Root inventory invocation required")
    base, service, entrypoint = TARGETS[args.target]
    fd = os.open("/run/lock/iassetspro-deploy.lock", os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        s = os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or s.st_uid != 0 or s.st_nlink != 1 or s.st_mode & 0o022:
            raise ValueError("Trusted deployment lock required")
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if run("/usr/bin/systemctl", "show", "-p", "ActiveState", "--value", service) != "active":
            raise ValueError("Dedicated service not active")
        pid = int(run("/usr/bin/systemctl", "show", "-p", "MainPID", "--value", service))
        if pid <= 1:
            raise ValueError("Dedicated main process unavailable")
        cwd = os.readlink("/proc/" + str(pid) + "/cwd")
        result = inventory(base, entrypoint, args.active, args.rollback, cwd, measure)
        if run("/usr/bin/systemctl", "show", "-p", "MainPID", "--value", service) != str(pid) or os.readlink("/proc/" + str(pid) + "/cwd") != cwd:
            raise ValueError("Main process changed during inventory")
        print(json.dumps(result, indent=2))
    finally:
        os.close(fd)

if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.SubprocessError):
        raise SystemExit("Release inventory unavailable; preserve all releases and inspect privately.")
