import os
import pathlib
import tempfile
import unittest
from audit_dedicated_release_retention import inventory

class DedicatedReleaseInventoryTests(unittest.TestCase):
    active, rollback, old = "a"*40, "b"*40, "c"*40
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = pathlib.Path(self.temp.name).resolve()
        self.root = self.base / "releases"
        self.root.mkdir()
        for sha in [self.active, self.rollback, self.old]:
            p = self.root / sha
            p.mkdir()
            (p / "RELEASE_SHA").write_text(sha)
            (p / "server.js").write_text("fixture")
        (self.base / "current").symlink_to(self.root / self.active)
    def tearDown(self):
        self.temp.cleanup()
    def audit(self, active=None, rollback=None, cwd=None):
        return inventory(self.base, "server.js", active or self.active, rollback or self.rollback,
                         cwd or self.root / self.active, lambda p: 1024, os.getuid())
    def test_roles_and_no_deletion_authority(self):
        r = self.audit()
        self.assertEqual([x["role"] for x in r["releases"]], ["active", "retained_rollback", "retired_review_required"])
        self.assertEqual(r["retiredReviewBytes"], 1024)
        self.assertFalse(r["deletionAuthorized"])
        self.assertEqual(r["inventoryDigest"], self.audit()["inventoryDigest"])
    def test_wrong_process_and_current_or_rollback_refused(self):
        for kwargs in [{"cwd": self.root / self.old}, {"active": self.old}, {"rollback": "d"*40}, {"rollback": self.active}]:
            with self.subTest(kwargs=kwargs), self.assertRaises((ValueError, OSError)):
                self.audit(**kwargs)
    def test_unknown_or_tampered_release_held(self):
        (self.root / self.old / "RELEASE_SHA").write_text("d"*40)
        (self.root / ("e"*40)).symlink_to(self.root / self.active)
        r = self.audit()
        self.assertEqual(len(r["exceptions"]), 2)
        self.assertEqual(r["retiredReviewBytes"], 0)
        self.assertEqual(r["status"], "review_required")
    def test_unsafe_rollback_permissions_refused(self):
        (self.root / self.rollback).chmod(0o777)
        with self.assertRaises(ValueError):
            self.audit()
    def test_exact_two_releases_reports_inventory_not_recovery_proof(self):
        import shutil
        shutil.rmtree(self.root / self.old)
        r = self.audit()
        self.assertEqual(r["status"], "two_release_inventory")
        self.assertFalse(r["deletionAuthorized"])
