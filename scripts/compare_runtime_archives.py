#!/usr/bin/env python3
"""Compare runtime archive contents without comparing gzip container metadata."""
import argparse
import hashlib
import pathlib
import tarfile

from verify_runtime_archive import allowed_member


def _member_index(archive_path):
    index = {}
    with tarfile.open(archive_path, "r:gz") as archive:
        for member in archive:
            path = pathlib.PurePosixPath(member.name)
            canonical = str(path)
            if path.is_absolute() or ".." in path.parts or "\\" in member.name:
                raise ValueError("unsafe runtime member: " + member.name)
            if canonical in index:
                raise ValueError("duplicate runtime member: " + canonical)
            allowed_member(member)
            if member.isdir():
                signature = ("directory", member.mode)
            elif member.isfile():
                stream = archive.extractfile(member)
                if stream is None:
                    raise ValueError("runtime member cannot be read: " + canonical)
                hasher = hashlib.sha256()
                size = 0
                for block in iter(lambda: stream.read(1024 * 1024), b""):
                    hasher.update(block)
                    size += len(block)
                if size != member.size:
                    raise ValueError("runtime member size mismatch: " + canonical)
                signature = ("file", member.mode, size, hasher.hexdigest())
            else:
                raise ValueError("unsupported runtime member type: " + canonical)
            index[canonical] = signature
    return index


def compare_runtime_archives(expected_path, actual_path):
    expected = _member_index(expected_path)
    actual = _member_index(actual_path)
    if expected != actual:
        missing = sorted(set(expected) - set(actual))
        extra = sorted(set(actual) - set(expected))
        changed = sorted(name for name in set(expected) & set(actual) if expected[name] != actual[name])
        raise ValueError(
            "runtime archive contents differ; missing="
            + ",".join(missing[:8])
            + "; extra="
            + ",".join(extra[:8])
            + "; changed="
            + ",".join(changed[:8])
        )
    return len(expected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("expected_archive")
    parser.add_argument("actual_archive")
    args = parser.parse_args()
    count = compare_runtime_archives(args.expected_archive, args.actual_archive)
    print(f"Runtime archive contents match ({count} members); gzip container metadata ignored.")


if __name__ == "__main__":
    main()
