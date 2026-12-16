import datetime as dt
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock
import capture
import verify

class VerifyTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.now=dt.datetime(2026,12,16,4,30,tzinfo=dt.timezone.utc)
        captured=self.now-dt.timedelta(hours=1)
        self.p=self.root/captured.strftime('%Y%m%dT%H%M%SZ')
        self.p.mkdir(mode=0o700)
        r={'version':1,'kind':'local_online_database_backup_catalog_verified','customerId':'gtp','database':capture.DB,'releaseSha':'a'*40,'capturedAt':captured.isoformat(),'verifiedAt':(captured+dt.timedelta(seconds=2)).isoformat(),'restoreVerified':False,'offHostVerified':False}
        for name,key,size in [('database.dump','sha256','bytes'),('database.toc','catalogSha256','catalogBytes')]:
            data=name.encode()
            f=self.p/name;f.touch(mode=0o600);f.write_bytes(data)
            r[key]=hashlib.sha256(data).hexdigest();r[size]=len(data)
        self.r=r
        self.receipt=self.p/'receipt.json';self.receipt.touch(mode=0o600);self.write_receipt()
        self.decoder=Mock()
    def write_receipt(self):
        self.receipt.write_text(json.dumps(self.r))
    def check(self):
        return verify.verify_record(verify.select_latest(self.root),self.now,self.decoder)
    def test_verified(self):
        r=self.check();self.assertEqual(r['status'],'local_archive_decode_verified');self.assertFalse(r['restoreVerified']);self.assertFalse(r['offHostVerified']);self.decoder.assert_called_once_with(self.p/'database.dump')
    def test_modified(self):
        (self.p/'database.dump').write_bytes(b'corrupt file!')
        with self.assertRaises(ValueError):self.check()
        self.decoder.assert_not_called()
    def test_catalog_modified(self):
        (self.p/'database.toc').write_bytes(b'corrupt')
        with self.assertRaises(ValueError):self.check()
    def test_stale(self):
        self.now+=dt.timedelta(hours=31)
        with self.assertRaises(ValueError):self.check()
    def test_wrong_identity(self):
        self.r['customerId']='other';self.write_receipt()
        with self.assertRaises(ValueError):self.check()
    def test_false_restore_claim(self):
        self.r['restoreVerified']=True;self.write_receipt()
        with self.assertRaises(ValueError):self.check()
    def test_bad_mode(self):
        (self.p/'database.dump').chmod(0o644)
        with self.assertRaises(ValueError):self.check()
    def test_partial(self):
        (self.root/'.partial-20261216T041000Z').mkdir(mode=0o700)
        with self.assertRaises(ValueError):self.check()
    def test_decode_failure(self):
        self.decoder.side_effect=RuntimeError('decode failed')
        with self.assertRaises(RuntimeError):self.check()
    def test_oversized_receipt(self):
        self.receipt.write_text(' '*8193)
        with self.assertRaises(ValueError):self.check()
    def test_unexpected_object(self):
        (self.p/'extra').touch()
        with self.assertRaises(ValueError):self.check()
if __name__=='__main__':unittest.main()
