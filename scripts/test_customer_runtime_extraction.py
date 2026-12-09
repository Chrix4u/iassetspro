import hashlib
import io
import os
import pathlib
import tarfile
import tempfile
import unittest
from extract_customer_runtime import extract_customer_runtime
from verify_installed_customer_runtime import verify_installed

class CustomerRuntimeExtractionTests(unittest.TestCase):
    sha = "a" * 40
    def archive(self, root, extra=None, embedded=None):
        path = root / ("iassetspro-release-" + self.sha + ".tar.gz")
        with tarfile.open(path, "w:gz") as t:
            for name, data in [("RELEASE_SHA", (embedded or self.sha).encode()), ("server.js", b"fixture"), ("prisma/schema.prisma", b"fixture")]:
                m = tarfile.TarInfo(name)
                m.size = len(data)
                m.mode = 0o6755 if name == "server.js" else 0o666
                t.addfile(m, io.BytesIO(data))
            if extra:
                t.addfile(extra, io.BytesIO(b"x" * extra.size))
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        manifest = root / (path.name + ".sha256")
        manifest.write_text(digest + "  " + path.name + "\n")
        return path, manifest, digest
    def test_safe_extraction_and_exclusive_destination(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            archive, manifest, digest = self.archive(root)
            dest = root / self.sha
            extract_customer_runtime(archive, manifest, self.sha, digest, dest)
            self.assertEqual((dest / "server.js").read_bytes(), b"fixture")
            self.assertEqual((dest / "server.js").stat().st_mode & 0o7777, 0o755)
            self.assertEqual((dest / "prisma/schema.prisma").stat().st_mode & 0o7777, 0o644)
            with self.assertRaises(FileExistsError):
                extract_customer_runtime(archive, manifest, self.sha, digest, dest)
    def test_rechecks_installed_tree_and_refuses_changed_or_added_payload(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            archive, manifest, digest = self.archive(root)
            dest = root / self.sha
            extract_customer_runtime(archive, manifest, self.sha, digest, dest)
            self.assertEqual(verify_installed(archive, manifest, self.sha, digest, dest, os.getuid(), os.getgid()), digest)
            (dest / "server.js").write_bytes(b"changed")
            with self.assertRaises(ValueError):
                verify_installed(archive, manifest, self.sha, digest, dest, os.getuid(), os.getgid())
            (dest / "server.js").write_bytes(b"fixture")
            (dest / "extra.js").write_bytes(b"unexpected")
            with self.assertRaises(ValueError):
                verify_installed(archive, manifest, self.sha, digest, dest, os.getuid(), os.getgid())
    def test_refuses_wrong_checksum_and_embedded_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            archive, manifest, digest = self.archive(root)
            with self.assertRaises(ValueError):
                extract_customer_runtime(archive, manifest, self.sha, "b"*64, root / self.sha)
            self.assertFalse((root / self.sha).exists())
            archive, manifest, digest = self.archive(root, embedded="b"*40)
            with self.assertRaises(ValueError):
                extract_customer_runtime(archive, manifest, self.sha, digest, root / self.sha)
            self.assertFalse((root / self.sha).exists())
    def test_rejects_traversal_links_and_development_payloads(self):
        for name, kind in [("../escape", tarfile.REGTYPE), ("evil-link", tarfile.SYMTYPE), ("seed-data.sql", tarfile.REGTYPE), (".env", tarfile.REGTYPE)]:
            with self.subTest(name=name), tempfile.TemporaryDirectory() as tmp:
                root = pathlib.Path(tmp)
                m = tarfile.TarInfo(name)
                m.type = kind
                if kind == tarfile.SYMTYPE:
                    m.linkname = "/etc/passwd"
                else:
                    m.size = 1
                archive, manifest, digest = self.archive(root, m)
                with self.assertRaises(ValueError):
                    extract_customer_runtime(archive, manifest, self.sha, digest, root / self.sha)
                self.assertFalse((root / self.sha).exists())

if __name__ == "__main__":
    unittest.main()
