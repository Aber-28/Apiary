#!/usr/bin/env bash
# Run only INSIDE a disposable CI container, without host Docker or writable host mounts.
set -euo pipefail
[ "$(id -u)" != 0 ]
test -f /.dockerenv
test ! -S /var/run/docker.sock
mkdir -p "$HOME/.apiary-preview" "$HOME/.local/share/apiary-preview"
touch "$HOME/.apiary-preview/db-password"
echo keep > "$HOME/unrelated.txt"
sudo mkdir -p /var/lib/docker /var/lib/containerd /var/lib/postgresql
sudo touch /var/lib/docker/test-data /var/lib/containerd/test-data
# A native PostgreSQL cluster should have been initialized but not started by apt.
pg_lsclusters
for pkg in docker.io postgresql nodejs; do
 test "$(dpkg-query -W -f='${db:Status-Abbrev}' "$pkg" | cut -c1-2)" = ii
done
# Feed the answers via a real controlling terminal, without granting permission to host resources.
python3 - <<'PY'
import os, pty, select, time
pid, fd = pty.fork()
if pid == 0:
    os.execvp("bash", ["bash", "/source/reset-test-vm.sh", "--full"])
prompts = [
    (b"Also remove local Claude Code", b"n\n"),
    (b"Also purge system Node.js", b"y\n"),
    (b"Also purge Git and curl", b"n\n"),
    (b"Type WIPE TEST VM to continue:", b"WIPE TEST VM\n"),
]
out = b""
pending = b""
deadline = time.monotonic() + 180
try:
    while time.monotonic() < deadline:
        if not select.select([fd], [], [], 1)[0]:
            continue
        try:
            chunk = os.read(fd, 65536)
        except OSError:
            break
        if not chunk:
            break
        out += chunk
        pending += chunk
        if prompts and prompts[0][0] in pending:
            marker, answer = prompts.pop(0)
            pending = pending.split(marker, 1)[1]
            os.write(fd, answer)
    else:
        os.kill(pid, 9)
        raise RuntimeError("Full reset timed out")
finally:
    os.close(fd)
    _, status = os.waitpid(pid, 0)
    print(out.decode(errors="replace"))
assert not prompts, "Missing destructive confirmation prompt"
assert os.waitstatus_to_exitcode(status) == 0
assert b"Selected reset scope completed" in out
PY
for pkg in docker.io postgresql postgresql-common nodejs; do
 status=$(dpkg-query -W -f='${db:Status-Abbrev}' "$pkg" 2>/dev/null || true)
 case "$status" in ii*|rc*) echo "Unexpected package: $pkg"; exit 1;; esac
done
for p in /var/lib/docker /var/lib/containerd /var/lib/postgresql /etc/postgresql "$HOME/.apiary-preview" "$HOME/.local/share/apiary-preview"; do
 test ! -e "$p"
done
test "$(cat "$HOME/unrelated.txt")" = keep
echo "Full test-stack package and storage purge passed in disposable Ubuntu"
