#!/usr/bin/env python3
"""Verify a CI runtime package before publication. No production input permitted."""
import hashlib
import pathlib
import re
import sys
import tarfile

SHA = re.compile(r"[0-9a-f]{40}")
FORBIDDEN = {".git", "private-iassetspro-cad", "credentials", "secrets"}
DATA_SUFFIXES = {".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3", ".pgdump", ".p12", ".pfx", ".key"}
MAX_ARCHIVE = 2 * 1024**3
# Only new CI artifacts must satisfy this additional customer runtime boundary.
# Historical recovery artifacts remain verifiable under their original rules.
CUSTOMER_NON_RUNTIME = {"seed-data.sql", "dev.pid", "vps-screenshots", "prisma/seed-demo-users-only.ts", "prisma/seed-rotary-printer.ts"}

def digest(path):
    with open(path, "rb") as f:
        h = hashlib.sha256()
        for block in iter(lambda: f.read(1024**2), b""):
            h.update(block)
        return h.hexdigest()

def checksum(path, name):
    text = pathlib.Path(path).read_text(encoding="ascii")
    m = re.fullmatch(r"([0-9a-f]{64})  "+re.escape(name)+r"\n?", text)
    if not m:
        raise ValueError("invalid checksum manifest")
    return m.group(1)

def allowed_member(member):
    p = pathlib.PurePosixPath(member.name)
    if p.is_absolute() or ".." in p.parts or "\\" in member.name or not (member.isdir() or member.isfile()):
        raise ValueError("unsafe archive member")
    parts = [x.lower() for x in p.parts]
    # "credentials" is also a legitimate application API route segment
    # (src/app/api/ai/config/credentials). Block private storage anywhere,
    # but block credential/secrets payload directories only at archive root.
    if ".git" in parts or "private-iassetspro-cad" in parts or (parts and parts[0] in {"credentials","secrets"}) or any(x.startswith(".env") for x in parts):
        raise ValueError("credential/config path in runtime: "+str(p))
    if p.suffix.lower() in DATA_SUFFIXES or p.parts[:1] in [("db",),("backups",),("storage",),("uploads",),("private",)]:
        raise ValueError("database or operational storage in runtime")
    if p.parts[:2] in [("public","uploads"),("public","generated-assets")]:
        raise ValueError("runtime upload storage in package")
    return str(p)

def inspect_archive(archive, manifest, sha, *, customer_clean=False):
    archive = pathlib.Path(archive)
    if not SHA.fullmatch(sha) or archive.name != f"iassetspro-release-{sha}.tar.gz":
        raise ValueError("invalid runtime identity")
    if archive.stat().st_size > MAX_ARCHIVE:
        raise ValueError("artifact too large")
    expected = checksum(manifest, archive.name)
    if digest(archive) != expected:
        raise ValueError("runtime checksum mismatch")
    members = {}
    with tarfile.open(archive,"r:gz") as t:
        for m in t:
            name = allowed_member(m)
            if customer_clean and any(name == excluded or name.startswith(excluded + "/") for excluded in CUSTOMER_NON_RUNTIME):
                raise ValueError("development payload in new customer runtime: " + name)
            if name in members:
                raise ValueError("duplicate archive member")
            members[name] = m
        for name in ("RELEASE_SHA","server.js","prisma/schema.prisma"):
            if name not in members or not members[name].isfile():
                raise ValueError("runtime entry missing")
        if t.extractfile(members["RELEASE_SHA"]).read(128).decode("ascii").strip() != sha:
            raise ValueError("embedded commit mismatch")
    return expected

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive")
    parser.add_argument("manifest")
    parser.add_argument("sha")
    parser.add_argument("--customer-clean", action="store_true")
    args = parser.parse_args()
    print(inspect_archive(args.archive, args.manifest, args.sha, customer_clean=args.customer_clean))
