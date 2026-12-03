import hashlib, pathlib, tempfile, tarfile, io, unittest, importlib.util, sys
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from verify_runtime_archive import inspect_archive

class StoragePolicyTests(unittest.TestCase):
    def fixture(self,d,extra=None):
        sha="a"*40
        p=pathlib.Path(d)/f"iassetspro-release-{sha}.tar.gz"
        with tarfile.open(p,"w:gz") as t:
            for n,b in [("RELEASE_SHA",sha.encode()),("server.js",b"runtime"),("prisma/schema.prisma",b"schema")]+([] if extra is None else [extra]):
                m=tarfile.TarInfo(n);m.size=len(b);t.addfile(m,io.BytesIO(b))
        c=pathlib.Path(str(p)+".sha256")
        c.write_text(hashlib.sha256(p.read_bytes()).hexdigest()+"  "+p.name+"\n")
        return p,c,sha
    def test_clean_runtime(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(len(inspect_archive(*self.fixture(d))),64)
    def test_database_and_credentials_rejected(self):
        for n in ("db/custom.db",".env","public/uploads/private.jpg","../escape","node_modules/x/key.p12"):
            with self.subTest(n=n),tempfile.TemporaryDirectory() as d:
                with self.assertRaises(ValueError):inspect_archive(*self.fixture(d,(n,b"private")))
    def test_checksum_mismatch(self):
        with tempfile.TemporaryDirectory() as d:
            p,c,sha=self.fixture(d);c.write_text("0"*64+"  "+p.name+"\n")
            with self.assertRaises(ValueError):inspect_archive(p,c,sha)
    def test_retention_is_after_final_health(self):
        core=(pathlib.Path(__file__).parent/"deploy-production-artifact-core.sh").read_text()
        self.assertGreater(core.index("vps-storage-maintenance.py"),core.index("final public health failed"))
        self.assertNotIn('case "$real" in "$RELEASES_DIR"/iassetspro-*) rm -rf',core)
        self.assertIn("--lock-fd 9 --cutover",core)
if __name__=="__main__":unittest.main()
