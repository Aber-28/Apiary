#!/usr/bin/env python3
"""Review and release a successful fresh-VM restoration; never start Apiary."""
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

spec = importlib.util.spec_from_file_location("verify_backup", Path(__file__).with_name("preview-verify-backup.py"))
check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)
require = check.require
command = check.command

QUARANTINE = """
BEGIN;
UPDATE execution_schedule SET state='interrupted', finished_at=clock_timestamp(),
 lease_token=NULL, lease_until=NULL WHERE state IN ('queued','leased');
DO $recurrence$ BEGIN
 IF to_regclass('public.recurrence_rules') IS NOT NULL THEN
  UPDATE recurrence_rules SET enabled=false WHERE enabled;
  UPDATE recurrence_occurrences SET state='cancelled' WHERE state='reserved';
 END IF;
END $recurrence$;
COMMIT;
"""

def read_hold(path):
    require(path.is_file() and not path.is_symlink() and path.stat().st_uid == os.getuid(),
            "Missing or unsafe recovery hold")
    try:
        info = json.loads(path.read_text())
    except ValueError:
        raise RuntimeError("Incomplete recovery hold; do not activate") from None
    require(isinstance(info, dict) and info.get("status") == "verified-restoration-staged"
            and re.fullmatch(r"[a-f0-9]{40}", str(info.get("commit", "")))
            and re.fullmatch(r"[a-f0-9]{32}", str(info.get("restore_id", ""))),
            "Recovery is not a verified staged restoration")
    return info

def main():
    require(os.getuid() != 0, "Run as your normal Ubuntu user, not root")
    require(len(sys.argv) == 1 and sys.stdin.isatty(),
            "Run interactively without arguments on the restored VM")
    os.umask(0o077)
    home = Path.home().resolve(strict=True)
    data = home / ".apiary-preview"
    hold = data / "recovery-hold"
    require(data.is_dir() and not data.is_symlink() and data.stat().st_uid == os.getuid(),
            "Missing or unsafe restored data directory")
    info = read_hold(hold)
    fd = os.open(data / "install.lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "r+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        require(read_hold(hold) == info, "Recovery hold changed; review again")
        for name in ("state.json", "db-mode", "db-url", "db-password"):
            p = data / name
            require(p.is_file() and not p.is_symlink() and p.stat().st_uid == os.getuid(),
                    "Missing or unsafe restored state file: " + name)
        password = (data / "db-password").read_text().strip()
        require(re.fullmatch(r"[a-f0-9]{48}", password) is not None
                and (data / "db-mode").read_text().strip() == "local"
                and (data / "db-url").read_text().strip() ==
                "postgresql://postgres:" + password + "@127.0.0.1:55432/apiary_preview",
                "Restored database configuration does not match")
        docker = ["docker", "--host", "unix:///var/run/docker.sock"]
        if subprocess.run(docker + ["info"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
            command(["sudo", "-v"])
            docker = ["sudo", *docker]
            command(docker + ["info"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        def output(args, **kw):
            return command(docker + args, capture_output=True, text=True, **kw).stdout.strip()
        def inspect(args):
            return output(args)
        require(inspect(["inspect", "-f", '{{index .Config.Labels "apiary.restore"}}', "apiary-preview-db"]) == info["restore_id"]
            and inspect(["volume", "inspect", "-f", '{{index .Labels "apiary.restore"}}', "apiary-preview-db"]) == info["restore_id"]
            and inspect(["inspect", "-f", '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}', "apiary-preview-db"]) == "apiary-preview-db",
            "Restored Docker resources do not match the recovery hold")
        require(inspect(["inspect", "-f", "{{.State.Running}}", "apiary-preview-db"]) == "false",
                "Database must be stopped before recovery review")
        state = json.loads((data / "state.json").read_text())
        def query(sql):
            return output(["exec", "-u", "postgres", "apiary-preview-db",
                "sh", "-c", 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec "$@"', "sh",
                "psql", "-w", "-XAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1",
                "-d", "apiary_preview", "-c", sql])
        schedule_sql = "SELECT coalesce(json_object_agg(state,n),'{}'::json) FROM (SELECT state,count(*) n FROM execution_schedule GROUP BY state) s"
        def recurrence_counts():
            if query("SELECT to_regclass('public.recurrence_rules') IS NOT NULL") != "t":
                return {"enabled": 0, "reserved": 0}
            return json.loads(query("SELECT json_build_object('enabled',(SELECT count(*) FROM recurrence_rules WHERE enabled),'reserved',(SELECT count(*) FROM recurrence_occurrences WHERE state='reserved'))"))
        command(docker + ["start", "apiary-preview-db"], stdout=subprocess.DEVNULL)
        confirmed = False
        try:
            for _ in range(60):
                if subprocess.run(docker + ["exec", "-u", "postgres", "apiary-preview-db",
                    "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "apiary_preview"],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError("Restored database did not start")
            require(output(["port", "apiary-preview-db", "5432/tcp"]) == "127.0.0.1:55432",
                    "Unexpected restored database port mapping")
            command(docker + ["exec", "-i", "-u", "postgres", "apiary-preview-db", "sh", "-c",
                    'IFS= read -r expected; [ "$expected" = "$POSTGRES_PASSWORD" ]'], input=password+"\n", text=True,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            restored = json.loads(query(check.SQL))
            counts = check.verify_records(state, restored)
            schedules = json.loads(query(schedule_sql))
            recurrence_before = recurrence_counts()
            running = sum(row["status"] == "running" for row in restored["tasks"])
            print(json.dumps({"backup_commit": info["commit"], "counts": counts,
                "schedule_states": schedules, "recurrences": recurrence_before, "running_tasks": running}, indent=2))
            print("Queued and leased schedules will be marked interrupted, never automatically replayed. Recurring definitions will be paused and unpublished reservations cancelled if present.")
            print("Running attempts remain unchanged and require explicit expired-lease reconciliation.")
            print("Review all restored credentials, integrations, meetings, reports, project paths and external effects.")
            print("Ensure the original VM is offline or isolated. Activation does not disable other integration timers on later normal startup.")
            if input("Type QUARANTINE AND RELEASE to confirm review: ") != "QUARANTINE AND RELEASE":
                print("Cancelled; recovery hold retained.")
                return
            query(QUARANTINE)
            after = json.loads(query(schedule_sql))
            require(not after.get("queued") and not after.get("leased"),
                    "Active schedules remain; recovery hold retained")
            recurrence_after = recurrence_counts()
            require(not recurrence_after['enabled'] and not recurrence_after['reserved'],
                    'Active recurring definitions or reservations remain; recovery hold retained')
            # Verify task identities and history again after quarantine.
            check.verify_records(state, json.loads(query(check.SQL)))
            receipt = {"status": "reviewed-recovery", "backup_commit": info["commit"],
                "restore_id": info["restore_id"], "schedule_states_before": schedules,
                "schedule_states_after": after, "recurrences_before": recurrence_before,
                "recurrences_after": recurrence_after, "running_tasks": running}
            confirmed = True
        finally:
            command(docker + ["stop", "apiary-preview-db"], stdout=subprocess.DEVNULL)
        if confirmed:
            require(read_hold(hold) == info, "Recovery hold changed; refusing release")
            receipt_path = data / ("recovery-activation-" + info["restore_id"] + ".json")
            with receipt_path.open("x") as stream:
                json.dump(receipt, stream, indent=2)
                stream.write("\n")
                stream.flush()
                os.fsync(stream.fileno())
            hold.unlink()
            print("Recovery hold released. Apiary and PostgreSQL remain stopped.")
            print("Use only a CI-approved recovery-capable installer. Review interrupted work before explicitly rescheduling.")

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        print("Activation stopped: " + (str(error) if isinstance(error, RuntimeError) else type(error).__name__), file=sys.stderr)
        sys.exit(1)
