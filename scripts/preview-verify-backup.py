#!/usr/bin/env python3
"""Verify a trusted local Apiary backup by restoring it in an isolated container.

Never starts Apiary, changes its checkout, or connects to its live database.
Only run on backups you created or obtained from a trusted source.
"""
import hashlib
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

FILES = {"database.dump", "database.contents", "local-state.tar.gz",
         "local-state.contents", "manifest.txt"}
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
SQL = """
SELECT json_build_object(
 'tasks',COALESCE((SELECT json_agg(json_build_object(
  'organisationId',t.organisation_id,'taskId',t.id,'projectId',t.project_id,
  'status',t.status,
  'verified',COALESCE(a.status='succeeded' AND v.accepted
    AND EXISTS(SELECT 1 FROM evidence e WHERE e.organisation_id=t.organisation_id AND e.attempt_id=a.id),false)
 )) FROM tasks t
 LEFT JOIN LATERAL (SELECT id,status FROM attempts WHERE organisation_id=t.organisation_id AND task_id=t.id ORDER BY generation DESC LIMIT 1) a ON true
 LEFT JOIN verifications v ON v.organisation_id=t.organisation_id AND v.attempt_id=a.id),'[]'::json),
 'attempts',(SELECT count(*) FROM attempts),
 'evidence',(SELECT count(*) FROM evidence),
 'verifications',(SELECT count(*) FROM verifications),
 'schedules',(SELECT count(*) FROM execution_schedule),
 'migrations',(SELECT count(*) FROM apiary_migrations)
);
"""

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def command(args, **kw):
    return subprocess.run(args, check=True, **kw)

def validate_bundle(source, stage):
    for name in FILES | {"SHA256SUMS"}:
        entry = source / name
        require(entry.is_file() and not entry.is_symlink(),
                "Missing or unsafe backup file: " + name)
    require((source / "SHA256SUMS").stat().st_size <= 4096,
            "Unexpected checksum manifest size")
    expected = {}
    for line in (source / "SHA256SUMS").read_text(encoding="ascii").splitlines():
        match = re.fullmatch(r"([0-9a-f]{64})  ([a-zA-Z0-9.-]+)", line)
        require(match is not None, "Invalid checksum manifest")
        digest, name = match.groups()
        require(name in FILES and name not in expected, "Unexpected or duplicate checksum entry")
        expected[name] = digest
    require(set(expected) == FILES, "Incomplete checksum manifest")
    # Verify a private copy rather than later reopening the original input.
    for name, digest in expected.items():
        dest = stage / name
        shutil.copyfile(source / name, dest)
        os.chmod(dest, 0o600)
        digestor = hashlib.sha256()
        with dest.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digestor.update(block)
        actual = digestor.hexdigest()
        require(actual == digest, "Checksum mismatch: " + name)
    require((stage / "manifest.txt").stat().st_size <= 4096, "Unexpected manifest size")
    manifest = {}
    for line in (stage / "manifest.txt").read_text(encoding="ascii").splitlines():
        key, sep, value = line.partition("=")
        require(sep and key not in manifest, "Malformed manifest")
        manifest[key] = value
    require(manifest.get("format") == "apiary-preview-offline-v1"
            and manifest.get("database_mode") == "local"
            and re.fullmatch(r"[a-f0-9]{40}", manifest.get("commit", "")), "Unsupported backup format")
    state = None
    seen = set()
    # Read file contents without extracting links, devices or arbitrary paths.
    # This is an archive/record verification, not an extraction utility.
    with tarfile.open(stage / "local-state.tar.gz", "r:gz") as archive:
        for entry in archive:
            path = PurePosixPath(entry.name)
            require(not path.is_absolute() and ".." not in path.parts
                    and path.parts and path.parts[0] == ".apiary-preview",
                    "Unexpected path in local-state archive")
            name = str(path)
            require(name not in seen, "Duplicate path in local-state archive")
            seen.add(name)
            if name in {".apiary-preview/state.json", ".apiary-preview/db-mode",
                        ".apiary-preview/db-url", ".apiary-preview/db-password"}:
                require(entry.isfile(), "Required state entry is not a regular file")
            if entry.isfile():
                with archive.extractfile(entry) as stream:
                    if name == ".apiary-preview/state.json":
                        require(entry.size <= 256 * 1024 * 1024, "State exceeds verification size limit")
                        state = json.load(stream)
                    else:
                        while stream.read(1024 * 1024):
                            pass
            elif not (entry.isdir() or entry.issym() or entry.islnk()):
                raise RuntimeError("Unsupported special file in archive")
    require(isinstance(state, dict) and isinstance(state.get("tasks"), dict),
            "Missing or invalid application task state")
    require({".apiary-preview/db-mode", ".apiary-preview/db-url",
             ".apiary-preview/db-password"} <= seen, "Missing saved database configuration")
    return manifest, state

def verify_records(state, restored):
    indexed = {}
    for row in restored["tasks"]:
        key = (row["organisationId"], row["taskId"])
        require(key not in indexed, "Duplicate restored task identity")
        indexed[key] = row
    linked = pending = stale = 0
    for task in state["tasks"].values():
        link = task.get("postgresLink")
        if not link:
            continue
        require(isinstance(link, dict) and all(isinstance(link.get(k), str)
                and UUID.fullmatch(link[k]) for k in ("organisationId", "taskId", "projectId")),
                "Invalid linked task identity")
        row = indexed.get((link["organisationId"], link["taskId"]))
        if row is None and task.get("postgresStatus") == "pending":
            pending += 1
            continue
        require(row is not None and row["projectId"] == link["projectId"],
                "Local task is missing or belongs to a different restored database project")
        require(row["status"] != "done" or row["verified"],
                "Completed restored task has no accepted independent verification")
        if task.get("postgresStatus") != row["status"]:
            stale += 1
        linked += 1
    return {"linked_tasks_checked": linked, "pending_uncreated_links": pending,
            "stale_local_projections": stale, "database_tasks": len(indexed),
            **{name: restored[name] for name in ("attempts", "evidence", "verifications", "schedules", "migrations")}}

def main():
    require(os.getuid() != 0, "Run as your normal Ubuntu user, not root")
    require(len(sys.argv) == 2, "Usage: python3 scripts/preview-verify-backup.py BACKUP_DIRECTORY")
    source = Path(sys.argv[1]).resolve(strict=True)
    require(source.is_dir(), "Backup directory required")
    os.umask(0o077)
    docker = ["docker", "--host", "unix:///var/run/docker.sock"]
    probe = subprocess.run(docker + ["info"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if probe.returncode:
        command(["sudo", "-v"])
        docker = ["sudo", *docker]
        command(docker + ["info"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with tempfile.TemporaryDirectory(prefix="apiary-recovery-check-") as directory:
        stage = Path(directory)
        manifest, state = validate_bundle(source, stage)
        name = "apiary-recovery-check-" + uuid.uuid4().hex
        created = False
        try:
            # No host mounts or published ports; a trusted local image only.
            command(docker + ["run", "--pull=never", "--network=none",
                "--name", name, "--label", "apiary.recovery-check=true",
                "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "-d", "postgres:16"],
                stdout=subprocess.DEVNULL)
            created = True
            for _ in range(60):
                ready = subprocess.run(docker + ["exec", "-u", "postgres", name,
                    "pg_isready", "-h", "127.0.0.1", "-U", "postgres"],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                if ready.returncode == 0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError("Isolated recovery database did not start")
            command(docker + ["exec", "-u", "postgres", name,
                    "createdb", "-h", "127.0.0.1", "apiary_recovery"])
            with (stage / "database.dump").open("rb") as dump:
                command(docker + ["exec", "-i", "-u", "postgres", name,
                    "pg_restore", "--exit-on-error", "--no-owner", "--no-acl",
                    "-h", "127.0.0.1", "-d", "apiary_recovery"], stdin=dump,
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            result = command(docker + ["exec", "-u", "postgres", name,
                "psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1",
                "-d", "apiary_recovery", "-c", SQL], capture_output=True, text=True)
            counts = verify_records(state, json.loads(result.stdout))
        finally:
            if created:
                command(docker + ["rm", "-fv", name], stdout=subprocess.DEVNULL)
        print(json.dumps({"result": "isolated recovery check passed",
                          "backup_commit": manifest["commit"], **counts}, indent=2))
        print("Live installation unchanged. This check does not activate or restore a VM.")

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError, tarfile.TarError) as error:
        # Do not print subprocess arguments, database contents, or credentials.
        message = str(error) if isinstance(error, RuntimeError) else type(error).__name__
        print("Recovery check failed: " + message, file=sys.stderr)
        sys.exit(1)
