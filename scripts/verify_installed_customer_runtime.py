#!/usr/bin/env python3
"""Recheck a previously extracted customer runtime against its certified archive."""
import os
import pathlib
import stat
import sys
import tarfile
from verify_runtime_archive import inspect_archive, allowed_member

def verify_installed(archive, manifest, sha, checksum, destination, uid=0, gid=0):
    if inspect_archive(archive, manifest, sha, customer_clean=True) != checksum:
        raise ValueError("reviewed artifact checksum mismatch")
    dest = pathlib.Path(destination)
    if not dest.is_absolute() or dest.name != sha or dest.resolve(strict=True) != dest:
        raise ValueError("canonical installed release required")
    files, dirs = set(), {"."}
    with tarfile.open(archive, "r:gz") as t:
        for member in t:
            name = allowed_member(member)
            target = dest / name
            for p in pathlib.PurePosixPath(name).parents:
                dirs.add(str(p))
            if member.isdir():
                dirs.add(name)
                continue
            files.add(name)
            s = target.lstat()
            mode = 0o755 if member.mode & 0o111 else 0o644
            if not stat.S_ISREG(s.st_mode) or s.st_uid != uid or s.st_gid != gid or s.st_nlink != 1 or stat.S_IMODE(s.st_mode) != mode or s.st_size != member.size or target.resolve(strict=True) != target:
                raise ValueError("installed file metadata mismatch")
            with target.open("rb") as f, t.extractfile(member) as expected:
                while True:
                    block = expected.read(1024 * 1024)
                    if f.read(len(block)) != block:
                        raise ValueError("installed file contents mismatch")
                    if not block:
                        if f.read(1):
                            raise ValueError("installed file length mismatch")
                        break
    seen_files, seen_dirs = set(), set()
    for base, children, leaf in os.walk(dest, followlinks=False):
        p = pathlib.Path(base)
        s = p.lstat()
        if not stat.S_ISDIR(s.st_mode) or s.st_uid != uid or s.st_gid != gid or stat.S_IMODE(s.st_mode) != 0o755:
            raise ValueError("installed directory metadata mismatch")
        seen_dirs.add(str(p.relative_to(dest)))
        for name in children:
            if (p / name).is_symlink():
                raise ValueError("unexpected directory symlink")
        for name in leaf:
            seen_files.add(str((p / name).relative_to(dest)))
    if seen_files != files or seen_dirs != dirs:
        raise ValueError("unexpected installed release content")
    return checksum

if __name__ == "__main__":
    try:
        print(verify_installed(*sys.argv[1:]))
    except Exception:
        print("Installed runtime verification refused.", file=sys.stderr)
        sys.exit(1)
