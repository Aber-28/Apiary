import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location("verify_backup", Path(__file__).resolve().parents[1] / "scripts/preview-verify-backup.py")
verify = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(verify)
RESTORE_SPEC = importlib.util.spec_from_file_location('restore_backup', Path(__file__).resolve().parents[1] / 'scripts/preview-restore.py')
restore = importlib.util.module_from_spec(RESTORE_SPEC)
RESTORE_SPEC.loader.exec_module(restore)
ACTIVATE_SPEC = importlib.util.spec_from_file_location('activate_recovery', Path(__file__).resolve().parents[1] / 'scripts/preview-activate-recovery.py')
activate = importlib.util.module_from_spec(ACTIVATE_SPEC)
ACTIVATE_SPEC.loader.exec_module(activate)
ORG = "00000000-0000-4000-8000-000000000001"
TASK = "00000000-0000-4000-8000-000000000002"
PROJECT = "00000000-0000-4000-8000-000000000003"
LINK = dict(organisationId=ORG, taskId=TASK, projectId=PROJECT)

class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / "source"
        self.stage = self.root / "stage"
        self.source.mkdir()
        self.stage.mkdir()
        self.state = {"tasks": {"a": {"postgresLink": LINK, "postgresStatus": "done"}}}
        self.restored = {"tasks": [{**LINK, "status": "done", "verified": True}],
                         **dict.fromkeys(("attempts", "evidence", "verifications", "schedules", "migrations"), 1)}
        (self.source / "manifest.txt").write_text("format=apiary-preview-offline-v1\ncommit=" + "a"*40 + "\ndatabase_mode=local\n")
        for name in ("database.dump", "database.contents", "local-state.contents"):
            (self.source / name).write_bytes(b"fixture")
        self.archive()
        self.checksums()

    def archive(self, extra=None):
        with tarfile.open(self.source / "local-state.tar.gz", "w:gz") as archive:
            files = {".apiary-preview/state.json": json.dumps(self.state).encode(),
                     ".apiary-preview/db-mode": b"local",
                     ".apiary-preview/db-url": b"fixture",
                     ".apiary-preview/db-password": b"fixture"}
            if extra:
                files.update(extra)
            for name, data in files.items():
                member = tarfile.TarInfo(name)
                member.size = len(data)
                archive.addfile(member, io.BytesIO(data))

    def checksums(self):
        (self.source / "SHA256SUMS").write_text("".join(
            hashlib.sha256((self.source / name).read_bytes()).hexdigest() + "  " + name + "\n"
            for name in sorted(verify.FILES)))

    def test_valid(self):
        manifest, state = verify.validate_bundle(self.source, self.stage)
        self.assertEqual(manifest["commit"], "a"*40)
        self.assertEqual(verify.verify_records(state, self.restored)["linked_tasks_checked"], 1)

    def test_modified_dump(self):
        (self.source / "database.dump").write_bytes(b"changed")
        with self.assertRaisesRegex(RuntimeError, "Checksum mismatch"):
            verify.validate_bundle(self.source, self.stage)

    def test_unexpected_manifest_path(self):
        with (self.source / "SHA256SUMS").open("a") as out:
            out.write("a"*64 + "  ../outside\n")
        with self.assertRaisesRegex(RuntimeError, "Invalid checksum manifest"):
            verify.validate_bundle(self.source, self.stage)

    def test_archive_path_traversal(self):
        self.archive({".apiary-preview/../../outside": b"unsafe"})
        self.checksums()
        with self.assertRaisesRegex(RuntimeError, "Unexpected path"):
            verify.validate_bundle(self.source, self.stage)
        self.assertFalse((self.root / "outside").exists())

    def test_missing_database_record(self):
        self.restored["tasks"] = []
        with self.assertRaisesRegex(RuntimeError, "missing or belongs"):
            verify.verify_records(self.state, self.restored)

    def test_unverified_completion(self):
        self.restored["tasks"][0]["verified"] = False
        with self.assertRaisesRegex(RuntimeError, "no accepted independent verification"):
            verify.verify_records(self.state, self.restored)

    def test_restore_regular_files(self):
        target = self.root / "restore"
        target.mkdir()
        restore.extract_state(self.source / "local-state.tar.gz", target)
        self.assertEqual(json.loads((target / "state.json").read_text()), self.state)
        self.assertEqual((target / "db-password").stat().st_mode & 0o777, 0o600)

    def test_restore_rejects_symlink(self):
        with tarfile.open(self.source / "local-state.tar.gz", "w:gz") as archive:
            link = tarfile.TarInfo(".apiary-preview/link")
            link.type = tarfile.SYMTYPE
            link.linkname = "/etc/passwd"
            archive.addfile(link)
        target = self.root / "restore"
        target.mkdir()
        with self.assertRaisesRegex(RuntimeError, "regular files and directories"):
            restore.extract_state(self.source / "local-state.tar.gz", target)
        self.assertFalse((target / "link").exists())

    def test_restore_rejects_reserved_file(self):
        self.archive({".apiary-preview/recovery-hold": b"unsafe"})
        target = self.root / "restore"
        target.mkdir()
        with self.assertRaisesRegex(RuntimeError, "reserved recovery file"):
            restore.extract_state(self.source / "local-state.tar.gz", target)

    def test_activation_rejects_incomplete_hold(self):
        hold = self.root / "recovery-hold"
        hold.write_text("INCOMPLETE")
        with self.assertRaisesRegex(RuntimeError, "Incomplete recovery hold"):
            activate.read_hold(hold)

    def test_activation_requires_bound_resource_identity(self):
        hold = self.root / "recovery-hold"
        info = {"status": "verified-restoration-staged", "commit": "a"*40}
        hold.write_text(json.dumps(info))
        with self.assertRaisesRegex(RuntimeError, "not a verified"):
            activate.read_hold(hold)
        info["restore_id"] = "b"*32
        hold.write_text(json.dumps(info))
        self.assertEqual(activate.read_hold(hold), info)

    def test_stale_projection(self):
        self.state["tasks"]["a"]["postgresStatus"] = "running"
        self.assertEqual(verify.verify_records(self.state, self.restored)["stale_local_projections"], 1)

if __name__ == "__main__":
    unittest.main()
