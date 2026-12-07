#!/usr/bin/env python3
"""Stage a trusted Apiary backup on a fresh VM, without starting Apiary."""
import importlib.util
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import uuid

spec = importlib.util.spec_from_file_location("verify_backup", Path(__file__).with_name("preview-verify-backup.py"))
check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)
require = check.require
command = check.command

def extract_state(archive_path, destination):
    # No symlinks, hardlinks, special files, archive ownership or unsafe modes.
    # This intentionally rejects linked project trees rather than guessing how
    # to recreate them on a new machine.
    with tarfile.open(archive_path, "r:gz") as archive:
        for member in archive:
            parts = PurePosixPath(member.name).parts
            require(parts and parts[0] == ".apiary-preview" and
                    ".." not in parts, "Unsafe state path")
            if len(parts) == 1:
                require(member.isdir(), "Invalid state root")
                continue
            require(parts[1] not in {"install.lock", "recovery-hold"},
                    "Archive contains a reserved recovery file")
            target = destination.joinpath(*parts[1:])
            if member.isdir():
                target.mkdir(mode=0o700, parents=True, exist_ok=True)
            elif member.isfile():
                target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                with archive.extractfile(member) as source, target.open("xb") as out:
                    shutil.copyfileobj(source, out)
                target.chmod(0o700 if member.mode & 0o100 else 0o600)
            else:
                raise RuntimeError("Restore requires regular files and directories; linked workspaces need manual recovery")

def absent(path):
    return not os.path.lexists(path)

def main():
    require(os.getuid() != 0, "Run as your normal Ubuntu user, not root")
    require(len(sys.argv) == 2, "Usage: python3 scripts/preview-restore.py BACKUP_DIRECTORY")
    require(sys.stdin.isatty(), "Restoration requires an interactive terminal")
    os.umask(0o077)
    home = Path.home().resolve(strict=True)
    data = home / ".apiary-preview"
    checkout = home / ".local/share/apiary-preview"
    unit = home / ".config/systemd/user/apiary-preview.service"
    require(all(absent(p) for p in (data, checkout, unit, home / ".apiary",
        home / ".local/share/apiary", home / ".config/systemd/user/apiary.service",
        home / ".config/systemd/user/default.target.wants/apiary-preview.service")),
        "Existing Apiary installation or service detected; use a fresh VM")
    docker = ["docker", "--host", "unix:///var/run/docker.sock"]
    probe = subprocess.run(docker + ["info"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if probe.returncode:
        command(["sudo", "-v"])
        docker = ["sudo", *docker]
        command(docker + ["info"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    def output(args):
        return command(docker + args, capture_output=True, text=True).stdout.strip()
    def fresh_database():
        require("apiary-preview-db" not in output(["ps", "-a", "--format", "{{.Names}}"]).splitlines()
                and "apiary-preview-db" not in output(["volume", "ls", "--format", "{{.Name}}"]).splitlines(),
                "Existing preview database container or volume detected; nothing will be overwritten")
    fresh_database()
    command(docker + ["image", "inspect", "postgres:16"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with tempfile.TemporaryDirectory(prefix="apiary-restore-", dir=home) as temporary:
        stage = Path(temporary)
        manifest, state = check.validate_bundle(Path(sys.argv[1]).resolve(strict=True), stage)
        require(manifest.get("source_home") == str(home),
                "Backup was made for a different home path or lacks its source path; use the same Ubuntu username/home")
        extracted = stage / "extracted"
        extracted.mkdir()
        extract_state(stage / "local-state.tar.gz", extracted)
        password = (extracted / "db-password").read_text().strip()
        require(re.fullmatch(r"[a-f0-9]{48}", password) is not None
                and (extracted / "db-mode").read_text().strip() == "local"
                and (extracted / "db-url").read_text().strip() ==
                "postgresql://postgres:" + password + "@127.0.0.1:55432/apiary_preview",
                "Backup does not contain matching installer-managed local database credentials")
        envfile = stage / "restore-db.env"
        envfile.write_text("POSTGRES_PASSWORD=" + password + "\nPOSTGRES_DB=apiary_preview\n")
        print("Restore commit:", manifest["commit"])
        print("Destination:", data)
        print("Creates a new apiary-preview-db container and volume. Does not start Apiary.")
        print("Keep the old VM stopped or isolated. Restored schedules and integrations may act when later enabled.")
        require(input("Type RESTORE FRESH VM to continue: ") == "RESTORE FRESH VM", "Restoration cancelled")
        fresh_database()
        require(absent(checkout) and absent(unit), "Installation appeared during confirmation")
        data.mkdir(mode=0o700)  # Atomic no-overwrite reservation.
        hold = data / "recovery-hold"
        hold.write_text("INCOMPLETE: do not start Apiary. Inspect recovery before removing this file.\n")
        label = "apiary.restore=" + uuid.uuid4().hex
        # Do not automatically delete partially restored resources on failure.
        # The incomplete hold prevents the supported installer/server starting.
        command(docker + ["volume", "create", "--label", label, "apiary-preview-db"], stdout=subprocess.DEVNULL)
        require(output(["volume", "inspect", "-f", '{{index .Labels "apiary.restore"}}', "apiary-preview-db"]) == label.split("=")[1],
                "Volume collision; refusing to restore")
        command(docker + ["run", "--pull=never", "--name", "apiary-preview-db",
            "--label", label, "--env-file", str(envfile), "-p", "127.0.0.1:55432:5432",
            "-v", "apiary-preview-db:/var/lib/postgresql/data", "-d", "postgres:16"], stdout=subprocess.DEVNULL)
        try:
            for _ in range(60):
                ready = subprocess.run(docker + ["exec", "-u", "postgres", "apiary-preview-db",
                    "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "apiary_preview"],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                if ready.returncode == 0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError("New restore database did not start")
            with (stage / "database.dump").open("rb") as dump:
                command(docker + ["exec", "-i", "-u", "postgres", "apiary-preview-db",
                    "sh", "-c", 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec "$@"', "sh",
                    "pg_restore", "--no-password", "--single-transaction", "--exit-on-error", "--no-owner", "--no-acl",
                    "-h", "127.0.0.1", "-d", "apiary_preview"], stdin=dump,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            restored = json.loads(output(["exec", "-u", "postgres", "apiary-preview-db",
                "sh", "-c", 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec "$@"', "sh",
                "psql", "-w", "-XAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1",
                "-d", "apiary_preview", "-c", check.SQL]))
            counts = check.verify_records(state, restored)
            schedules = json.loads(output(["exec", "-u", "postgres", "apiary-preview-db",
                "sh", "-c", 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec "$@"', "sh",
                "psql", "-w", "-XAt", "-h", "127.0.0.1", "-d", "apiary_preview", "-c",
                "SELECT coalesce(json_object_agg(state,n),'{}'::json) FROM (SELECT state,count(*) n FROM execution_schedule GROUP BY state) s"]))
            for child in extracted.iterdir():
                child.rename(data / child.name)
        finally:
            command(docker + ["stop", "apiary-preview-db"], stdout=subprocess.DEVNULL)
        hold.write_text(json.dumps({"status": "verified-restoration-staged", "commit": manifest["commit"],
            "counts": counts, "schedule_states": schedules, "restore_id": label.split("=")[1]}, indent=2) + "\n")
        print(hold.read_text())
        print("Restoration staged. Apiary and its database are stopped. Review all schedules, external workspaces, credentials and integrations before activating.")
        print("Do not remove the recovery hold until you have reviewed the recovery documentation.")

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError, tarfile.TarError) as error:
        print("Restore stopped: " + (str(error) if isinstance(error, RuntimeError) else type(error).__name__), file=sys.stderr)
        print("If staging began, leave the recovery hold in place and inspect the new resources. No existing installation was overwritten intentionally.", file=sys.stderr)
        sys.exit(1)
