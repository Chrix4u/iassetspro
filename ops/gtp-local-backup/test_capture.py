import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch
import capture

class CapacityTests(unittest.TestCase):
    def test_capacity(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            self.assertEqual(capture.capacity(p,capture.RESERVE+capture.LIMIT+3*1024**2),0)
            with self.assertRaises(ValueError): capture.capacity(p,capture.RESERVE)
            record=p/'20261214T234500Z';record.mkdir(mode=0o700)
            f=record/'database.dump';f.touch(mode=0o600);f.write_bytes(b'fixture')
            self.assertEqual(capture.capacity(p,capture.RESERVE+capture.LIMIT+3*1024**2),7)
            self.assertEqual(capture.digest(f)[1],7)
            with patch.object(capture,'MAX_RECORDS',1):
                with self.assertRaises(ValueError): capture.capacity(p,capture.RESERVE+capture.LIMIT+3*1024**2)
            f.chmod(0o644)
            with self.assertRaises(ValueError): capture.capacity(p,capture.RESERVE+capture.LIMIT+3*1024**2)
    def test_reject_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d);(p/'20261214T234500Z').symlink_to('/tmp')
            with self.assertRaises(ValueError):capture.capacity(p,capture.RESERVE+capture.LIMIT+3*1024**2)
if __name__=='__main__':unittest.main()
