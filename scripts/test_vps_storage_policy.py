import hashlib, pathlib, tempfile, tarfile, io, unittest, importlib.util, sys, os
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from verify_runtime_archive import inspect_archive, allowed_member
spec=importlib.util.spec_from_file_location("vps_storage_maintenance",pathlib.Path(__file__).parent/"vps-storage-maintenance.py")
maintenance=importlib.util.module_from_spec(spec)
spec.loader.exec_module(maintenance)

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
    def test_legitimate_credentials_api_route_is_allowed_but_root_secret_payloads_are_not(self):
        route=tarfile.TarInfo("src/app/api/ai/config/credentials/route.ts")
        self.assertEqual(allowed_member(route),"src/app/api/ai/config/credentials/route.ts")
        for name in ("credentials/production.json","secrets/provider-key.json"):
            with self.subTest(name=name),self.assertRaises(ValueError):
                allowed_member(tarfile.TarInfo(name))
    def test_retired_verifier_bytecode_is_narrowly_recognized(self):
        name="iassetspro-aaaaaaaaaaaa-20261205-120000"
        self.assertTrue(maintenance.known_retired_generated_file("scripts/__pycache__/verify_runtime_archive.cpython-39.pyc",name))
        self.assertTrue(maintenance.known_retired_generated_file("scripts/__pycache__/verify_runtime_archive.cpython-312.pyc",name))
        for path in ("scripts/__pycache__/unknown.cpython-39.pyc","scripts/__pycache__/verify_runtime_archive.py","scripts/__pycache__/verify_runtime_archive.cpython-39.pyc.bak","private/__pycache__/verify_runtime_archive.cpython-39.pyc"):
            self.assertFalse(maintenance.known_retired_generated_file(path,name))
        source=(pathlib.Path(__file__).parent/"vps-storage-maintenance.py").read_text()
        self.assertLess(source.index("sys.dont_write_bytecode = True"),source.index("from verify_runtime_archive import"))

    def test_new_runtime_package_and_deployer_remove_group_world_write(self):
        core=(pathlib.Path(__file__).parent/"deploy-production-artifact-core.sh").read_text()
        workflow=(pathlib.Path(__file__).parent.parent/".github/workflows/ci.yml").read_text()
        self.assertLess(core.index("umask 022"),core.index('mkdir -p "$NEW_RELEASE"'))
        self.assertIn("tar --mode=go-w --dereference --hard-dereference",workflow)
        self.assertIn('substr($1,6,1) == "w" || substr($1,9,1) == "w"',workflow)

    def test_retention_is_after_final_health(self):
        core=(pathlib.Path(__file__).parent/"deploy-production-artifact-core.sh").read_text()
        self.assertGreater(core.index("vps-storage-maintenance.py"),core.index("final public health failed"))
        self.assertNotIn('case "$real" in "$RELEASES_DIR"/iassetspro-*) rm -rf',core)
        self.assertIn("--lock-fd 9 --cutover",core)

    def test_active_release_sha_newline_is_trimmed_correctly(self):
        core=(pathlib.Path(__file__).parent/"deploy-production-artifact-core.sh").read_text()
        line=next(line for line in core.splitlines() if "ACTIVE/RELEASE_SHA" in line)
        self.assertIn(r"tr -d '\r\n'", line)
        self.assertNotIn(r"tr -d '\\r\\n'", line)

    def test_release_identity_requires_exact_canonical_directory(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)/"releases";root.mkdir()
            sha="b"*40
            release=root/f"iassetspro-{sha[:12]}-20261203-120000";release.mkdir()
            (release/"RELEASE_SHA").write_text(sha)
            with patch.object(maintenance,"ROOT",root):
                self.assertEqual(maintenance.sha_for(release),sha)
                wrong=root/"iassetspro-not-a-release";wrong.mkdir()
                (wrong/"RELEASE_SHA").write_text(sha)
                with self.assertRaises(ValueError):maintenance.sha_for(wrong)
                alias=root/"iassetspro-alias";alias.symlink_to(release,target_is_directory=True)
                with self.assertRaises(ValueError):maintenance.sha_for(alias)
    def test_release_root_must_not_be_group_or_world_writable(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)/"releases";root.mkdir()
            sha="c"*40
            release=root/f"iassetspro-{sha[:12]}-20261203-120000";release.mkdir()
            (release/"RELEASE_SHA").write_text(sha)
            root.chmod(0o777)
            with patch.object(maintenance,"ROOT",root):
                with self.assertRaisesRegex(ValueError,"release root ownership or permissions are unsafe"):
                    maintenance.sha_for(release)

    def test_runtime_comparison_rejects_modified_and_unpublished_files(self):
        with tempfile.TemporaryDirectory() as d:
            archive,manifest,sha=self.fixture(d)
            root=pathlib.Path(d)
            release=root/f"iassetspro-{sha[:12]}-20261203-120000";release.mkdir()
            (release/"RELEASE_SHA").write_text(sha)
            (release/"server.js").write_text("runtime")
            (release/"prisma").mkdir()
            (release/"prisma/schema.prisma").write_text("schema")
            (release/".env").write_text("SYNTHETIC=secret");(release/".env").chmod(0o600)
            current=root/"current";previous=root/"previous"
            current.mkdir();previous.mkdir()
            (current/".env").write_text("SYNTHETIC=secret")
            (previous/".env").write_text("SYNTHETIC=secret")
            shared=root/"shared";shared.mkdir()
            (release/"public").mkdir()
            (release/"public/generated-assets").symlink_to(shared,target_is_directory=True)
            with patch.object(maintenance,"SHARED",shared):
                self.assertEqual(maintenance.same_runtime(release,archive,current,previous),release/".env")
                (release/"server.js").write_text("modified")
                with self.assertRaises(ValueError):maintenance.same_runtime(release,archive,current,previous)
                (release/"server.js").write_text("runtime")
                (release/"unexpected.txt").write_text("not in durable release")
                with self.assertRaises(ValueError):maintenance.same_runtime(release,archive,current,previous)
    def test_retired_delta_requires_private_verified_copy_and_rejects_unknown_files(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d);archive,_,sha=self.fixture(d,("playwright-report/index.html",b"test report"))
            release=root/f"iassetspro-{sha[:12]}-20261203-120000";release.mkdir()
            (release/"RELEASE_SHA").write_text(sha);(release/"server.js").write_text("runtime")
            (release/"prisma").mkdir();(release/"prisma/schema.prisma").write_text("schema")
            (release/".env").write_text("SYNTHETIC=old");(release/".env").chmod(0o600)
            current=root/"current";previous=root/"previous";current.mkdir();previous.mkdir()
            (current/".env").write_text("SYNTHETIC=new");(previous/".env").write_text("SYNTHETIC=new")
            ops=root/"ops";ops.mkdir(mode=0o700)
            extra=release/"node_modules/@prisma/engines/schema-engine-rhel-openssl-1.0.x";extra.parent.mkdir(parents=True);extra.write_bytes(b"generated");extra.chmod(0o664)
            with patch.object(maintenance,"OPS",ops):
                with self.assertRaises(ValueError):maintenance.same_runtime(release,archive,current,previous)
                env,files=maintenance.same_runtime(release,archive,current,previous,retired_delta=True,prepare=True)
                self.assertEqual(set(files),{str(extra.relative_to(release))})
                maintenance.record_config(env,sha);maintenance.record_generated_supplement(files,sha)
                maintenance.normalize_inactive_permissions(release)
                self.assertEqual(extra.stat().st_mode&0o022,0)
                maintenance.same_runtime(release,archive,current,previous,retired_delta=True)
                extra.write_bytes(b"modified")
                with self.assertRaises(ValueError):maintenance.record_generated_supplement(files,sha)
                (release/"unknown.txt").write_text("private unknown")
                with self.assertRaisesRegex(ValueError,"unpublished runtime files"):
                    maintenance.same_runtime(release,archive,current,previous,retired_delta=True)

    def test_recovery_report_binds_runtime_and_removed_legacy_sqlite_hash(self):
        sha="a"*40
        runtime="b"*64
        payload=b"SQLite format 3\x00"+b"x"*32
        report={
            "schema_version":1,
            "release_sha":sha,
            "source_sha256":"c"*64,
            "runtime_sha256":runtime,
            "removed_members":["./db","./db/custom.db"],
            "removed_files":{"db/custom.db":{"size":len(payload),"sha256":hashlib.sha256(payload).hexdigest()}},
        }
        self.assertIs(maintenance.validate_recovery_report(report,sha,runtime),report)
        clean={"schema_version":1,"release_sha":sha,"source_sha256":runtime,"runtime_sha256":runtime,"removed_members":[],"removed_files":{}}
        self.assertIs(maintenance.validate_recovery_report(clean,sha,runtime),clean)
        invalid_clean=dict(clean);invalid_clean["source_sha256"]="c"*64
        with self.assertRaises(ValueError):maintenance.validate_recovery_report(invalid_clean,sha,runtime)
        invalid=dict(report);invalid["runtime_sha256"]="d"*64
        with self.assertRaises(ValueError):maintenance.validate_recovery_report(invalid,sha,runtime)
        invalid=dict(report);invalid["removed_members"]=["./db","./db/customer.csv"]
        with self.assertRaises(ValueError):maintenance.validate_recovery_report(invalid,sha,runtime)

    def test_runtime_comparison_allows_only_exact_ci_removed_legacy_sqlite_file(self):
        with tempfile.TemporaryDirectory() as d:
            archive,manifest,sha=self.fixture(d)
            root=pathlib.Path(d)
            release=root/f"iassetspro-{sha[:12]}-20261203-120000";release.mkdir()
            (release/"RELEASE_SHA").write_text(sha)
            (release/"server.js").write_text("runtime")
            (release/"prisma").mkdir()
            (release/"prisma/schema.prisma").write_text("schema")
            (release/".env").write_text("SYNTHETIC=secret");(release/".env").chmod(0o600)
            current=root/"current";previous=root/"previous"
            current.mkdir();previous.mkdir()
            (current/".env").write_text("SYNTHETIC=secret")
            (previous/".env").write_text("SYNTHETIC=secret")
            shared=root/"shared";shared.mkdir()
            (release/"public").mkdir()
            (release/"public/generated-assets").symlink_to(shared,target_is_directory=True)
            payload=b"SQLite format 3\x00"+b"x"*32
            db_dir=release/"db";db_dir.mkdir()
            (db_dir/"custom.db").write_bytes(payload)
            report={
                "schema_version":1,
                "release_sha":sha,
                "source_sha256":"c"*64,
                "runtime_sha256":maintenance.digest(archive),
                "removed_members":["./db","./db/custom.db"],
                "removed_files":{"db/custom.db":{"size":len(payload),"sha256":hashlib.sha256(payload).hexdigest()}},
            }
            with patch.object(maintenance,"SHARED",shared), patch.object(maintenance,"ROOT",root):
                self.assertEqual(maintenance.same_runtime(release,archive,current,previous,report),release/".env")
                (db_dir/"custom.db").write_bytes(b"SQLite format 3\x00"+b"y"*32)
                with self.assertRaisesRegex(ValueError,"differs from exact CI artifact"):
                    maintenance.same_runtime(release,archive,current,previous,report)
                (db_dir/"custom.db").write_bytes(payload)
                (db_dir/"extra.txt").write_text("not part of the CI artifact")
                with self.assertRaisesRegex(ValueError,"unverified runtime database payload"):
                    maintenance.same_runtime(release,archive,current,previous,report)

    def test_maintenance_locks_are_exclusive(self):
        with tempfile.TemporaryDirectory() as d:
            lock=pathlib.Path(d)/"deploy.lock"
            fd=maintenance.lock(lock)
            try:
                with self.assertRaises(BlockingIOError):maintenance.lock(lock)
            finally:os.close(fd)
    def test_recovery_workflow_is_publish_only_and_provenance_gated(self):
        workflow=(pathlib.Path(__file__).parent.parent/".github/workflows/publish-runtime-recovery.yml").read_text()
        for marker in ("workflow_dispatch","conclusion","merged_at","production-release","verify_runtime_archive.py","sanitize_runtime_archive.py","sanitization.json","gh release download"):
            self.assertIn(marker,workflow)
        self.assertIn('gh release view "$tag" --repo "$GITHUB_REPOSITORY" --json tagName,isDraft,assets',workflow)
        self.assertIn("compare_runtime_archives.py",workflow)
        self.assertIn("jq -r '.isDraft' <<<\"$RELEASE\"",workflow)
        self.assertNotIn("jq -r '.draft' <<<\"$RELEASE\"",workflow)
        self.assertIn('sha256sum -c "$file.sha256"',workflow)
        self.assertNotIn('cmp "release-artifact/$file"',workflow)
        self.assertNotIn('gh api "repos/$GITHUB_REPOSITORY/releases/tags/$tag"',workflow)
        self.assertNotIn("iassetspro-deploy-artifact",workflow)
        self.assertNotIn("ssh ",workflow)

if __name__=="__main__":unittest.main()
