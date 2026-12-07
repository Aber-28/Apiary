"""Interactive installer smoke test using only Python's standard library (Linux PTY)."""
import contextlib
import http.cookiejar
import json
import os
import pty
import select
import signal
import tempfile
import subprocess
import termios
import time
import urllib.error
import urllib.request

URL = "postgresql://postgres:preview-test-only@127.0.0.1:5432/apiary_preview"
PASSWORD = "SmokeOnlySecret42!"
BASE = "http://127.0.0.1:7792"
SERVICE_TEST = os.environ.get("PREVIEW_SYSTEMD_SMOKE") == "1"
LOCAL_DB = SERVICE_TEST and os.environ.get("PREVIEW_SERVICE_DATABASE") == "docker"
home_context = contextlib.nullcontext(os.path.expanduser("~")) if SERVICE_TEST else tempfile.TemporaryDirectory(prefix="apiary-guided-")
with home_context as home:
    if SERVICE_TEST:
        for rel in (".apiary-preview", ".local/share/apiary-preview", ".config/systemd/user/apiary-preview.service"):
            assert not os.path.lexists(os.path.join(home, rel)), "Service test requires a clean disposable runner home"
    env = dict(os.environ, HOME=home, APIARY_PREVIEW_YES="0", APIARY_PREVIEW_PORT="7792")
    env.pop("APIARY_PREVIEW_DATABASE_URL", None)
    pid, fd = pty.fork()
    if pid == 0:
        os.execvpe("bash", ["bash", "-o", "pipefail", "-c", "cat install-preview.sh | bash"], env)
    pending = b""
    transcript = b""
    def expect(prompt, timeout=180):
        global pending, transcript
        token = prompt.encode()
        deadline = time.monotonic() + timeout
        while token not in pending:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise RuntimeError("Installer did not reach prompt: " + prompt)
            if select.select([fd], [], [], min(remaining, 1))[0]:
                data = os.read(fd, 65536)
                if not data:
                    raise RuntimeError("Installer exited before prompt: " + prompt)
                pending += data
                transcript += data
        pending = pending.split(token, 1)[1]
    def enter(value, hidden=False):
        if hidden:
            assert not termios.tcgetattr(fd)[3] & termios.ECHO, "Prompt appeared before echo was disabled"
        os.write(fd, (value + "\n").encode())
    try:
        expect("Database: local (automatic Docker) or external [local]: ")
        enter("local" if LOCAL_DB else "external")
        if not LOCAL_DB:
            expect("PostgreSQL connection URL: ")
            enter(URL, hidden=True)
        expect("Web login username [apiary]: ")
        enter("preview-user")
        expect("Password: ")
        enter(PASSWORD, hidden=True)
        expect("Type it again: ")
        enter(PASSWORD, hidden=True)
        expect("Will you access Apiary from another device? [n]: ")
        enter("y")
        expect("Do you have an FQDN (fully qualified domain name) for Apiary? [n]: ")
        enter("y")
        expect("Apiary FQDN (hostname only, e.g. apiary.example.com) []: ")
        enter("https://invalid.example.com")
        expect("Enter a valid hostname, without https://, a path or a port.")
        expect("Apiary FQDN (hostname only, e.g. apiary.example.com) []: ")
        enter("apiary.test.example")
        expect("Trusted reverse proxy IPv4 address (127.0.0.1 if on this VM) [127.0.0.1]: ")
        enter("127.0.0.1")
        expect("Install Apiary as a systemd service (start at boot and keep running after logout)? [")
        expect("]: ")
        enter("y" if SERVICE_TEST else "n")
        if SERVICE_TEST:
            if LOCAL_DB:
                expect("Enable system Docker at boot and set the Apiary database restart policy? [y]: ")
                enter("y")
            expect("Apiary service is running. You may close this terminal.")
            subprocess.run(["systemctl", "--user", "is-enabled", "--quiet", "apiary-preview.service"], check=True)
            subprocess.run(["systemctl", "--user", "is-active", "--quiet", "apiary-preview.service"], check=True)
        else:
            expect("running at http://127.0.0.1:7792")
        assert PASSWORD.encode() not in transcript, "Web password echoed"
        assert URL.encode() not in transcript, "Database URL echoed"
        for name in ("db-url", "auth.json"):
            assert os.stat(os.path.join(home, ".apiary-preview", name)).st_mode & 0o077 == 0
        try:
            urllib.request.urlopen(BASE + "/api/preview/health", timeout=10)
        except urllib.error.HTTPError as error:
            assert error.code == 401
        else:
            raise AssertionError("Expected login requirement")
        opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        req = urllib.request.Request(BASE + "/api/login",
            data=json.dumps({"username": "preview-user", "password": PASSWORD}).encode(),
            headers={"Content-Type": "application/json"}, method="POST")
        with opener.open(req, timeout=10) as response:
            assert response.status == 200
        with opener.open(BASE + "/api/preview/health", timeout=10) as response:
            assert json.load(response)["enabled"]
        with opener.open(BASE + "/api/service", timeout=10) as response:
            assert not json.load(response)["supported"]
        for name, value in (("access-mode", "fqdn"), ("access-fqdn", "apiary.test.example"), ("access-proxy", "127.0.0.1")):
            with open(os.path.join(home, ".apiary-preview", name)) as config:
                assert config.read().strip() == value
        def remote(path, headers, body=None, method=None, expected=200):
            req = urllib.request.Request(BASE + path, headers=headers,
                data=None if body is None else json.dumps(body).encode(), method=method)
            try:
                response = urllib.request.urlopen(req, timeout=10)
            except urllib.error.HTTPError as error:
                assert error.code == expected, error.read()
                return error
            assert response.status == expected
            return response
        hostname = {"Host": "apiary.test.example", "X-Forwarded-Proto": "https"}
        remote("/api/preview/health", {"Host": "apiary.test.example"}, expected=403)
        remote("/api/preview/health", {**hostname, "Host": "wrong.test.example"}, expected=403)
        remote("/api/preview/health", hostname, expected=401)
        with remote("/api/login", {**hostname, "Content-Type": "application/json"},
            {"username": "preview-user", "password": PASSWORD}, "POST") as response:
            cookie = response.headers["Set-Cookie"]
            assert "; Secure" in cookie and "HttpOnly" in cookie
        authenticated = {**hostname, "Cookie": cookie.split(";", 1)[0]}
        with remote("/api/preview/health", authenticated) as response:
            assert json.load(response)["enabled"]
        remote("/api/account", {**authenticated, "Content-Type": "application/json"},
            {"current": PASSWORD}, "DELETE", expected=409)
        print("Guided hidden credentials, FQDN validation, trusted HTTPS proxy, authentication and service isolation passed")
        if SERVICE_TEST:
            for name in ("service-node", "service-port", "service-commit"):
                assert os.stat(os.path.join(home, ".apiary-preview", name)).st_mode & 0o077 == 0
            before = subprocess.check_output(["systemctl", "--user", "show", "-p", "MainPID", "--value", "apiary-preview.service"]).strip()
            subprocess.run(["systemctl", "--user", "restart", "apiary-preview.service"], check=True)
            for i in range(60):
                try:
                    with remote("/api/preview/health", authenticated) as response:
                        assert json.load(response)["enabled"]
                    break
                except (OSError, AssertionError):
                    time.sleep(1)
            else:
                raise AssertionError("Service restart did not restore authenticated FQDN access")
            after = subprocess.check_output(["systemctl", "--user", "show", "-p", "MainPID", "--value", "apiary-preview.service"]).strip()
            assert before != after and after != b"0"
            # The service must hold the same lock that excludes a competing installer.
            lockfile = os.path.join(home, ".apiary-preview", "install.lock")
            assert subprocess.run(["flock", "-n", lockfile, "true"]).returncode != 0
            print("Actual systemd user service enabled, restarted, authenticated and exclusively locked")
            if LOCAL_DB:
                policy = subprocess.check_output(["sudo", "docker", "--host", "unix:///var/run/docker.sock",
                    "inspect", "-f", "{{.HostConfig.RestartPolicy.Name}}", "apiary-preview-db"]).strip()
                assert policy == b"unless-stopped"
                subprocess.run(["systemctl", "is-enabled", "--quiet", "docker.service"], check=True)
                print("Local database container and system Docker boot restart policy verified")
            # Exercise the unchanged reset script against an actually running
            # service on this isolated runner. Never run full reset on a host.
            reset = subprocess.run(["script", "-qec", "bash reset-test-vm.sh --apiary-only", "/dev/null"],
                input="REMOVE APIARY\n", text=True, capture_output=True, timeout=90)
            assert reset.returncode == 0, reset.stdout[-4000:] + reset.stderr[-1000:]
            for rel in (".apiary-preview", ".local/share/apiary-preview", ".config/systemd/user/apiary-preview.service"):
                assert not os.path.lexists(os.path.join(home, rel)), "Reset left " + rel
            assert subprocess.run(["systemctl", "--user", "is-active", "--quiet", "apiary-preview.service"]).returncode != 0
            if LOCAL_DB:
                for resource in ("container", "volume"):
                    assert subprocess.run(["sudo", "docker", "--host", "unix:///var/run/docker.sock",
                        resource, "inspect", "apiary-preview-db"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode != 0
            print("Apiary-only reset stopped the actual service and removed its installation, data and local database when present")
    except Exception:
        # Keep test credentials out of printed output even if a prompt regresses.
        print(transcript.decode(errors="replace").replace(URL, "[test URL]").replace(PASSWORD, "[test password]")[-5000:])
        raise
    finally:
        if SERVICE_TEST:
            subprocess.run(["journalctl", "--user", "-u", "apiary-preview.service", "-n", "60", "--no-pager"], check=False)
            subprocess.run(["systemctl", "--user", "disable", "--now", "apiary-preview.service"], check=False)
        try:
            os.killpg(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        os.waitpid(pid, 0)
        os.close(fd)
