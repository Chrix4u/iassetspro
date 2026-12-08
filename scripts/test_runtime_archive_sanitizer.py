import copy
import hashlib
import io
import json
import pathlib
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from sanitize_runtime_archive import sanitize_runtime_archive
from compare_runtime_archives import compare_runtime_archives
from verify_runtime_archive import inspect_archive


class RuntimeArchiveSanitizerTests(unittest.TestCase):
    SHA = "a" * 40

    def fixture(self, directory, include_db=False, db_bytes=None, extra_db=None, extra_member=None, server_bytes=b"runtime"):
        archive = pathlib.Path(directory) / f"iassetspro-release-{self.SHA}.tar.gz"
        entries = [
            ("./RELEASE_SHA", self.SHA.encode("ascii"), False),
            ("./server.js", server_bytes, False),
            ("./prisma/schema.prisma", b"datasource db { provider = \"postgresql\" }", False),
        ]
        if include_db:
            entries.append(("./db/", b"", True))
            entries.append(("./db/custom.db", db_bytes if db_bytes is not None else b"SQLite format 3\x00" + b"x" * 64, False))
        if extra_db is not None:
            entries.append(("./db/" + extra_db[0], extra_db[1], False))
        if extra_member is not None:
            entries.append((extra_member[0], extra_member[1], False))

        with tarfile.open(archive, "w:gz") as bundle:
            for name, content, is_dir in entries:
                info = tarfile.TarInfo(name)
                if is_dir:
                    info.type = tarfile.DIRTYPE
                    info.mode = 0o755
                    bundle.addfile(info)
                else:
                    info.size = len(content)
                    info.mode = 0o644
                    bundle.addfile(info, io.BytesIO(content))

        manifest = pathlib.Path(str(archive) + ".sha256")
        manifest.write_text(hashlib.sha256(archive.read_bytes()).hexdigest() + "  " + archive.name + "\n", encoding="ascii")
        report = pathlib.Path(str(archive) + ".sanitization.json")
        return archive, manifest, report

    def test_removes_only_the_known_obsolete_sqlite_database(self):
        with tempfile.TemporaryDirectory() as directory:
            archive, manifest, report_path = self.fixture(directory, include_db=True)
            original_digest = hashlib.sha256(archive.read_bytes()).hexdigest()

            report = sanitize_runtime_archive(archive, manifest, self.SHA, report_path)

            self.assertEqual(set(report["removed_members"]), {"./db", "./db/custom.db"})
            legacy = b"SQLite format 3\x00" + b"x" * 64
            self.assertEqual(report["removed_files"]["db/custom.db"]["size"], len(legacy))
            self.assertEqual(report["removed_files"]["db/custom.db"]["sha256"], hashlib.sha256(legacy).hexdigest())
            self.assertEqual(report["source_sha256"], original_digest)
            self.assertNotEqual(report["runtime_sha256"], original_digest)
            self.assertEqual(inspect_archive(archive, manifest, self.SHA), report["runtime_sha256"])
            with tarfile.open(archive, "r:gz") as bundle:
                names = {str(pathlib.PurePosixPath(member.name)) for member in bundle}
            self.assertNotIn("db", names)
            self.assertNotIn("db/custom.db", names)
            self.assertEqual(json.loads(report_path.read_text())["release_sha"], self.SHA)

    def test_clean_archive_is_left_byte_for_byte_unchanged(self):
        with tempfile.TemporaryDirectory() as directory:
            archive, manifest, report_path = self.fixture(directory)
            original = archive.read_bytes()
            report = sanitize_runtime_archive(archive, manifest, self.SHA, report_path)
            self.assertEqual(archive.read_bytes(), original)
            self.assertEqual(report["removed_members"], [])
            self.assertEqual(report["removed_files"], {})
            self.assertEqual(report["source_sha256"], report["runtime_sha256"])
            self.assertEqual(inspect_archive(archive, manifest, self.SHA), report["runtime_sha256"])

    def test_compares_runtime_members_without_gzip_or_tar_timestamp_metadata(self):
        with tempfile.TemporaryDirectory() as directory:
            archive, manifest, report_path = self.fixture(directory)
            repacked = pathlib.Path(directory) / "repacked.tar.gz"
            with tarfile.open(archive, "r:gz") as source, tarfile.open(repacked, "w:gz") as target:
                for member in source:
                    clone = copy.copy(member)
                    clone.mtime = 123456789
                    data = source.extractfile(member) if member.isfile() else None
                    target.addfile(clone, data)
            self.assertNotEqual(hashlib.sha256(archive.read_bytes()).hexdigest(), hashlib.sha256(repacked.read_bytes()).hexdigest())
            self.assertEqual(compare_runtime_archives(archive, repacked), 3)

    def test_rejects_durable_archive_with_changed_runtime_content(self):
        with tempfile.TemporaryDirectory() as expected_dir, tempfile.TemporaryDirectory() as actual_dir:
            expected, _, _ = self.fixture(expected_dir)
            actual, _, _ = self.fixture(actual_dir, server_bytes=b"tampered runtime")
            with self.assertRaisesRegex(ValueError, "runtime archive contents differ"):
                compare_runtime_archives(expected, actual)

    def test_rejects_non_sqlite_database_before_modifying_archive(self):
        with tempfile.TemporaryDirectory() as directory:
            archive, manifest, report_path = self.fixture(directory, include_db=True, db_bytes=b"not a sqlite database")
            original = archive.read_bytes()
            with self.assertRaisesRegex(ValueError, "not a SQLite database"):
                sanitize_runtime_archive(archive, manifest, self.SHA, report_path)
            self.assertEqual(archive.read_bytes(), original)

    def test_rejects_unexpected_files_inside_legacy_database_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            archive, manifest, report_path = self.fixture(
                directory, include_db=True, extra_db=("customer-export.csv", b"must never be discarded")
            )
            original = archive.read_bytes()
            with self.assertRaisesRegex(ValueError, "unexpected legacy database payload"):
                sanitize_runtime_archive(archive, manifest, self.SHA, report_path)
            self.assertEqual(archive.read_bytes(), original)

    def test_rejects_forbidden_operational_or_secret_paths_outside_legacy_database(self):
        for name in ("./.env.production", "./public/uploads/private.jpg", "./backups/dump.pgdump"):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as directory:
                archive, manifest, report_path = self.fixture(directory, include_db=True, extra_member=(name, b"forbidden"))
                original = archive.read_bytes()
                with self.assertRaises(ValueError):
                    sanitize_runtime_archive(archive, manifest, self.SHA, report_path)
                self.assertEqual(archive.read_bytes(), original)

    def test_new_customer_archive_rejects_known_non_runtime_payloads_without_breaking_historical_recovery(self):
        for path in ("./seed-data.sql", "./dev.pid", "./vps-screenshots/01-dashboard.png", "./prisma/seed-demo-users-only.ts", "./prisma/seed-rotary-printer.ts"):
            with self.subTest(path=path), tempfile.TemporaryDirectory() as directory:
                archive, manifest, _ = self.fixture(directory, extra_member=(path, b"synthetic test payload"))
                self.assertEqual(inspect_archive(archive, manifest, self.SHA), hashlib.sha256(archive.read_bytes()).hexdigest())
                with self.assertRaisesRegex(ValueError, "development payload in new customer runtime"):
                    inspect_archive(archive, manifest, self.SHA, customer_clean=True)

    def test_customer_archive_preserves_required_reference_seed(self):
        with tempfile.TemporaryDirectory() as directory:
            archive, manifest, _ = self.fixture(directory, extra_member=("./prisma/seed-constants.ts", b"reference seed"))
            self.assertEqual(inspect_archive(archive, manifest, self.SHA, customer_clean=True), hashlib.sha256(archive.read_bytes()).hexdigest())

    def test_rejects_source_checksum_mismatch(self):
        with tempfile.TemporaryDirectory() as directory:
            archive, manifest, report_path = self.fixture(directory, include_db=True)
            manifest.write_text("0" * 64 + "  " + archive.name + "\n", encoding="ascii")
            original = archive.read_bytes()
            with self.assertRaisesRegex(ValueError, "source runtime checksum mismatch"):
                sanitize_runtime_archive(archive, manifest, self.SHA, report_path)
            self.assertEqual(archive.read_bytes(), original)


if __name__ == "__main__":
    unittest.main()
