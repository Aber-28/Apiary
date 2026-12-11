import os
import pathlib
import pty
import select
import subprocess
import tempfile
import time

def run(*args, **kwargs):
    return subprocess.run(args, check=True, text=True, **kwargs)

def exists(kind, name):
    return subprocess.run(["docker", kind, "inspect", name], stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL).returncode == 0

def interactive(env, response, expected, args="--apiary-only"):
    pid, fd = pty.fork()
    if pid == 0:
        os.execvpe("bash", ["bash", "-o", "pipefail", "-c",
                             "cat reset-test-vm.sh | bash -s -- " + args], env)
    out = b""
    sent = False
    deadline = time.monotonic() + 60
    try:
        while time.monotonic() < deadline:
            if select.select([fd], [], [], 1)[0]:
                try:
                    data = os.read(fd, 65536)
                except OSError:
                    break
                if not data:
                    break
                out += data
                if not sent and b"Type REMOVE APIARY to continue:" in out:
                    os.write(fd, (response + "\n").encode())
                    sent = True
        else:
            os.kill(pid, 9)
            raise RuntimeError("Interactive reset timed out")
    finally:
        os.close(fd)
        _, status = os.waitpid(pid, 0)
    transcript = out.decode(errors="replace")
    print(transcript)
    assert sent, "Final confirmation was not requested"
    assert os.waitstatus_to_exitcode(status) == expected
    return transcript

with tempfile.TemporaryDirectory(prefix="apiary-reset-") as home:
    H = pathlib.Path(home)
    env = dict(os.environ, HOME=home)
    for var in ("DOCKER_HOST", "DOCKER_CONTEXT", "XDG_CONFIG_HOME"):
        env.pop(var, None)
    for rel in (".apiary", ".apiary-preview", ".local/share/apiary",
                ".local/share/apiary-preview/src", ".config/apiary", ".local/bin"):
        (H / rel).mkdir(parents=True, exist_ok=True)
    (H / ".apiary/state.json").write_text("{}")
    (H / ".apiary-preview/db-password").write_text("disposable")
    (H / ".apiary-preview/install.lock").touch()
    (H / ".config/apiary/vault.key").write_text("fake key")
    (H / "keep.txt").write_text("unrelated file")
    (H / ".local/bin/apiary").symlink_to(H / ".local/share/apiary/bin/apiary.js")
    script = H / ".local/share/apiary-preview/src/server.js"
    script.write_text("setInterval(()=>{},1000);")
    child = subprocess.Popen(["node", "src/server.js"], cwd=script.parent.parent)
    try:
        run("docker", "volume", "create", "apiary-preview-db")
        run("docker", "volume", "create", "apiary-reset-unrelated")
        run("docker", "create", "--name", "apiary-preview-db",
            "-v", "apiary-preview-db:/var/lib/postgresql/data", "postgres:16")
        dry = run("bash", "reset-test-vm.sh", "--apiary-only", "--dry-run",
                  env=env, capture_output=True)
        assert "Dry run: nothing changed." in dry.stdout
        assert (H / ".apiary-preview").is_dir() and exists("volume", "apiary-preview-db")
        result = subprocess.run(["bash", "reset-test-vm.sh", "--apiary-only"],
                                env=env, stdin=subprocess.DEVNULL, start_new_session=True,
                                capture_output=True, text=True)
        assert result.returncode != 0 and (H / ".apiary-preview").is_dir()
        assert "Cancelled" in interactive(env, "NO", 1)
        assert exists("container", "apiary-preview-db")
        assert child.poll() is None
        assert "Selected reset scope completed" in interactive(env, "REMOVE APIARY", 0)
        child.wait(timeout=10)
        assert not (H / ".apiary").exists()
        assert not (H / ".apiary-preview").exists()
        assert not (H / ".local/share/apiary-preview").exists()
        assert not (H / ".config/apiary").exists()
        assert not (H / ".local/bin/apiary").is_symlink()
        assert (H / "keep.txt").read_text() == "unrelated file"
        assert not exists("container", "apiary-preview-db")
        assert not exists("volume", "apiary-preview-db")
        assert exists("volume", "apiary-reset-unrelated")
        print("Reset dry run, refusal without terminal, cancellation, process stop and scoped Docker removal passed")
    finally:
        if child.poll() is None:
            child.terminate()
            child.wait(timeout=10)
        subprocess.run(["docker", "rm", "-f", "apiary-preview-db"], check=False)
        subprocess.run(["docker", "volume", "rm", "apiary-preview-db", "apiary-reset-unrelated"], check=False)
