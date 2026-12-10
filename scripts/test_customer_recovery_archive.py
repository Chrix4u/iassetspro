import io
import pathlib
import tarfile
import tempfile
import unittest
from inspect_customer_recovery_archive import inspect_tar

class RecoveryArchiveTests(unittest.TestCase):
    release = "a"*40
    customer = "fixture"
    config = "etc/iassetspro-customers/fixture"
    def make(self, root, kind, entries):
        path = root / ("runtime.tar.gz" if kind == "runtime" else kind + ".tar")
        with tarfile.open(path, "w:gz" if kind == "runtime" else "w") as t:
            for name, data, typ, mode in entries:
                m = tarfile.TarInfo(name); m.type = typ; m.mode = mode
                if typ == tarfile.REGTYPE:
                    m.size = len(data); t.addfile(m, io.BytesIO(data))
                else:
                    if typ in (tarfile.SYMTYPE, tarfile.LNKTYPE): m.linkname = "/etc/passwd"
                    t.addfile(m)
        return path
    def file(self, name, data=b"fixture", mode=0o600):
        return name, data, tarfile.REGTYPE, mode
    def directory(self, name):
        return name, b"", tarfile.DIRTYPE, 0o700
    def config_entries(self):
        return [self.directory(self.config)] + [self.file(self.config + "/" + n) for n in ("runtime.env","redis.conf","redis.acl","ai-master/credential-key")] + [self.file("etc/systemd/system/iassetspro-customer-fixture" + s) for s in (".service","-redis.service")]
    def runtime_entries(self):
        return [self.file("RELEASE_SHA",self.release.encode()),self.file("server.js"),self.file("prisma/schema.prisma")]
    def test_valid_three_archive_types(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp)
            for kind, rows in [("storage",[self.directory("."),self.file("./objects/one")]),("configuration",self.config_entries()),("runtime",self.runtime_entries())]:
                report=inspect_tar(self.make(root,kind,rows),kind,self.customer,self.release)
                self.assertEqual(report["members"],len(rows))
    def test_bad_storage_paths_and_types(self):
        with tempfile.TemporaryDirectory() as tmp:
            for row in [self.file("../foreign"),self.file("/etc/passwd"),self.file("objects/one",mode=0o666),("link",b"",tarfile.SYMTYPE,0o700),("hard",b"",tarfile.LNKTYPE,0o700),("fifo",b"",tarfile.FIFOTYPE,0o600)]:
                with self.subTest(row=row),self.assertRaises(ValueError):
                    inspect_tar(self.make(pathlib.Path(tmp),"storage",[self.directory("."),row]),"storage",self.customer,self.release)
    def test_duplicate_and_file_parent(self):
        with tempfile.TemporaryDirectory() as tmp:
            for rows in [[self.file("a"),self.file("./a")],[self.file("a"),self.file("a/b")]]:
                with self.assertRaises(ValueError):
                    inspect_tar(self.make(pathlib.Path(tmp),"storage",[self.directory(".")]+rows),"storage",self.customer,self.release)
    def test_foreign_or_missing_configuration(self):
        with tempfile.TemporaryDirectory() as tmp:
            for rows in [self.config_entries()[:-1],self.config_entries()+[self.file("etc/iassetspro-customers/other/runtime.env")],self.config_entries()+[self.file("etc/systemd/system/other.service")]]:
                with self.assertRaises(ValueError):
                    inspect_tar(self.make(pathlib.Path(tmp),"configuration",rows),"configuration",self.customer,self.release)
    def test_runtime_release_and_secret_payload(self):
        with tempfile.TemporaryDirectory() as tmp:
            for rows in [[self.file("RELEASE_SHA",b"b"*40)]+self.runtime_entries()[1:],self.runtime_entries()+[self.file(".env")],self.runtime_entries()+[self.file("seed-data.sql")]]:
                with self.assertRaises(ValueError):
                    inspect_tar(self.make(pathlib.Path(tmp),"runtime",rows),"runtime",self.customer,self.release)

if __name__ == "__main__":
    unittest.main()
