#!/usr/bin/env python3
"""Normalize legacy CI runtime archives by removing only obsolete SQLite payloads.

The historical release bundle accidentally carried ./db/custom.db. The live
application uses PostgreSQL. This tool verifies the original CI checksum,
requires the exact legacy SQLite path and SQLite file signature, rejects all
other forbidden archive members, then rewrites the archive without that data.
"""
import argparse
import copy
import hashlib
import json
import os
import pathlib
import tarfile
import tempfile

from verify_runtime_archive import MAX_ARCHIVE, SHA, allowed_member, checksum, digest

SQLITE_MAGIC = b"SQLite format 3\x00"
LEGACY_DB_MEMBERS = {"db", "db/custom.db"}


def _safe_member(member):
    path = pathlib.PurePosixPath(member.name)
    if (
        path.is_absolute()
        or ".." in path.parts
        or "\\" in member.name
        or not (member.isdir() or member.isfile())
    ):
        raise ValueError("unsafe archive member: " + member.name)
    return path, str(path)


def sanitize_runtime_archive(archive_path, manifest_path, release_sha, report_path):
    archive = pathlib.Path(archive_path)
    manifest = pathlib.Path(manifest_path)
    report_file = pathlib.Path(report_path)

    if not SHA.fullmatch(release_sha) or archive.name != f"iassetspro-release-{release_sha}.tar.gz":
        raise ValueError("invalid runtime identity")
    if archive.stat().st_size > MAX_ARCHIVE:
        raise ValueError("artifact too large")

    source_manifest_digest = checksum(manifest, archive.name)
    source_digest = digest(archive)
    if source_digest != source_manifest_digest:
        raise ValueError("source runtime checksum mismatch")

    members = []
    seen = set()
    db_paths = []
    removed_files = {}

    with tarfile.open(archive, "r:gz") as source:
        for member in source:
            path, canonical = _safe_member(member)
            if canonical in seen:
                raise ValueError("duplicate archive member: " + canonical)
            seen.add(canonical)
            members.append((member, canonical))

            if canonical == "db":
                if not member.isdir():
                    raise ValueError("legacy database root must be a directory")
                db_paths.append(canonical)
                continue
            if canonical.startswith("db/"):
                if canonical != "db/custom.db" or not member.isfile():
                    raise ValueError("unexpected legacy database payload: " + canonical)
                stream = source.extractfile(member)
                if stream is None:
                    raise ValueError("legacy db/custom.db cannot be read")
                hasher = hashlib.sha256()
                header = stream.read(len(SQLITE_MAGIC))
                if header != SQLITE_MAGIC:
                    raise ValueError("legacy db/custom.db is not a SQLite database")
                hasher.update(header)
                size = len(header)
                for block in iter(lambda: stream.read(1024 * 1024), b""):
                    hasher.update(block)
                    size += len(block)
                if size != member.size:
                    raise ValueError("legacy db/custom.db size mismatch")
                removed_files[canonical] = {"size": size, "sha256": hasher.hexdigest()}
                db_paths.append(canonical)
                continue

            allowed_member(member)

        if db_paths:
            if set(db_paths) != LEGACY_DB_MEMBERS:
                raise ValueError("legacy SQLite directory is incomplete or contains unexpected members")
            if db_paths.count("db") != 1 or db_paths.count("db/custom.db") != 1:
                raise ValueError("legacy SQLite directory has duplicate or missing members")

        indexed = {canonical: member for member, canonical in members if canonical not in LEGACY_DB_MEMBERS}
        for required in ("RELEASE_SHA", "server.js", "prisma/schema.prisma"):
            if required not in indexed or not indexed[required].isfile():
                raise ValueError("runtime entry missing: " + required)
        with source.extractfile(indexed["RELEASE_SHA"]) as release_file:
            embedded_sha = release_file.read(128).decode("ascii").strip()
        if embedded_sha != release_sha:
            raise ValueError("embedded commit mismatch")

    removed = []
    if db_paths:
        fd, temp_name = tempfile.mkstemp(prefix=archive.name + ".sanitize-", suffix=".tmp", dir=archive.parent)
        os.close(fd)
        temp_path = pathlib.Path(temp_name)
        try:
            with tarfile.open(archive, "r:gz") as source, tarfile.open(temp_path, "w:gz", compresslevel=9) as target:
                for member in source:
                    _, canonical = _safe_member(member)
                    if canonical in LEGACY_DB_MEMBERS:
                        removed.append(member.name)
                        continue
                    data = source.extractfile(member) if member.isfile() else None
                    target.addfile(copy.copy(member), data)
            os.replace(temp_path, archive)
        finally:
            if temp_path.exists():
                temp_path.unlink()

    runtime_digest = digest(archive)
    manifest.write_text(f"{runtime_digest}  {archive.name}\n", encoding="ascii")
    report = {
        "schema_version": 1,
        "release_sha": release_sha,
        "source_sha256": source_digest,
        "runtime_sha256": runtime_digest,
        "removed_members": removed,
        "removed_files": removed_files,
        "sanitization": (
            "Removed the obsolete root-level SQLite database db/custom.db; "
            "the deployed application uses PostgreSQL."
            if removed
            else "No legacy SQLite payload was present; the CI archive was left unchanged."
        ),
    }
    report_file.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive")
    parser.add_argument("manifest")
    parser.add_argument("release_sha")
    parser.add_argument("report")
    args = parser.parse_args()
    print(json.dumps(sanitize_runtime_archive(args.archive, args.manifest, args.release_sha, args.report), sort_keys=True))


if __name__ == "__main__":
    main()
