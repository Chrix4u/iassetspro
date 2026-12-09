#!/usr/bin/env python3
"""Extract only a reviewed immutable customer archive into a new private release directory."""
import os
import pathlib
import re
import shutil
import sys
import tarfile
from verify_runtime_archive import inspect_archive, allowed_member

def extract_customer_runtime(archive, manifest, sha, checksum, destination):
    if not re.fullmatch(r"[0-9a-f]{64}", checksum):
        raise ValueError("invalid reviewed checksum")
    if inspect_archive(archive, manifest, sha, customer_clean=True) != checksum:
        raise ValueError("reviewed checksum mismatch")
    dest = pathlib.Path(destination)
    if not dest.is_absolute() or dest.parent.resolve(strict=True) != dest.parent or dest.name != sha:
        raise ValueError("invalid release directory")
    os.mkdir(dest, 0o700)
    with tarfile.open(archive, "r:gz") as t:
        total = count = 0
        for member in t:
            name = allowed_member(member)
            total += member.size
            count += 1
            if total > 4 * 1024**3 or count > 200000:
                raise ValueError("expanded archive exceeds limits")
            target = dest / name
            if member.isdir():
                target.mkdir(mode=0o755, parents=True, exist_ok=True)
                continue
            target.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
            fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
            with os.fdopen(fd, "wb") as out, t.extractfile(member) as source:
                shutil.copyfileobj(source, out)
                os.fchmod(out.fileno(), 0o755 if member.mode & 0o111 else 0o644)
                out.flush()
                os.fsync(out.fileno())
    if (dest / "RELEASE_SHA").read_text().strip() != sha:
        raise ValueError("release identity mismatch")
    for base, dirs, _files in os.walk(dest, topdown=False):
        for name in dirs:
            os.chmod(os.path.join(base, name), 0o755)
        fd = os.open(base, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    os.chmod(dest, 0o755)
    print(checksum)

if __name__ == "__main__":
    try:
        extract_customer_runtime(*sys.argv[1:])
    except Exception:
        print("Runtime extraction refused or incomplete; inspect privately.", file=sys.stderr)
        sys.exit(1)
