#!/usr/bin/env python3
"""Read-only structural validation of a dedicated customer's recovery tar files."""
import argparse
import json
import pathlib
import re
import tarfile
from verify_runtime_archive import allowed_member, CUSTOMER_NON_RUNTIME

MAX_MEMBERS = 200000
MAX_EXPANDED_BYTES = 64 * 1024**3
REQUIRED_STORAGE_DIRS = {".": 0o711, "app": 0o711, "app/data": 0o700, "uploads": 0o700, "objects": 0o700, "cad": 0o700, "ai-credentials": 0o700, "redis": 0o700}

def inspect_tar(path, kind, customer, release):
    if not re.fullmatch(r"[a-z][a-z0-9-]{0,29}", customer) or not re.fullmatch(r"[0-9a-f]{40}", release):
        raise ValueError("invalid recovery identity")
    if kind not in ("storage", "configuration", "runtime"):
        raise ValueError("unknown archive kind")
    config = "etc/iassetspro-customers/" + customer
    units = {"etc/systemd/system/iassetspro-customer-" + customer + suffix for suffix in (".service", "-redis.service")}
    required_config = {config + "/" + f for f in ("runtime.env", "redis.conf", "redis.acl", "ai-master/credential-key")} | units
    seen = {}
    modes = {}
    total = 0
    mode = "r:gz" if kind == "runtime" else "r:"
    with tarfile.open(path, mode) as archive:
        for m in archive:
            p = pathlib.PurePosixPath(m.name)
            name = str(p)
            if p.is_absolute() or ".." in p.parts or "\\" in m.name or any(ord(c) < 32 or ord(c) == 127 for c in m.name) or not (m.isfile() or m.isdir()) or m.issparse() or m.size < 0 or name in seen:
                raise ValueError("unsafe or duplicate recovery member")
            if name == "." and not m.isdir():
                raise ValueError("invalid archive root")
            if kind == "configuration":
                if not (name == config or name.startswith(config + "/") or name in units):
                    raise ValueError("configuration outside exact customer scope")
                if m.mode & 0o022 or m.mode & 0o7000:
                    raise ValueError("unsafe configuration mode")
            elif kind == "storage":
                if m.mode & 0o022 or m.mode & 0o7000:
                    raise ValueError("unsafe storage mode")
            else:
                allowed_member(m)
                if any(name == x or name.startswith(x + "/") for x in CUSTOMER_NON_RUNTIME):
                    raise ValueError("non-runtime payload")
            seen[name] = "file" if m.isfile() else "directory"
            modes[name] = m.mode & 0o7777
            total += m.size
            if len(seen) > MAX_MEMBERS or total > MAX_EXPANDED_BYTES:
                raise ValueError("recovery archive exceeds inspection capacity")
            if m.isfile():
                f = archive.extractfile(m)
                if f is None:
                    raise ValueError("unreadable archive member")
                if kind == "runtime" and name == "RELEASE_SHA":
                    if m.size > 128 or f.read().decode("ascii").strip() != release:
                        raise ValueError("runtime release mismatch")
                else:
                    remaining = m.size
                    while remaining:
                        chunk = f.read(min(remaining, 1024**2))
                        if not chunk:
                            raise ValueError("truncated member")
                        remaining -= len(chunk)
        for name in seen:
            for parent in pathlib.PurePosixPath(name).parents:
                if seen.get(str(parent)) == "file":
                    raise ValueError("file used as parent")
    if kind == "configuration":
        if seen.get(config) != "directory" or any(seen.get(n) != "file" for n in required_config):
            raise ValueError("missing required configuration")
    elif kind == "runtime":
        if any(seen.get(n) != "file" for n in ("RELEASE_SHA", "server.js", "prisma/schema.prisma")):
            raise ValueError("runtime entry missing")
    elif kind == "storage":
        if any(seen.get(n) != "directory" or modes[n] != mode for n, mode in REQUIRED_STORAGE_DIRS.items()):
            raise ValueError("missing or incorrectly protected required storage directory")
    return {"kind": kind, "members": len(seen), "expandedBytes": total}

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("archive")
    p.add_argument("kind", choices=["storage", "configuration", "runtime"])
    p.add_argument("customer")
    p.add_argument("release")
    a = p.parse_args()
    try:
        print(json.dumps(inspect_tar(a.archive, a.kind, a.customer, a.release)))
    except Exception:
        print("Recovery archive structure refused.", file=__import__("sys").stderr)
        raise SystemExit(1)
