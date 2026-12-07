"""Interactive installer smoke test using only Python's standard library (Linux PTY)."""
import http.cookiejar
import json
import os
import pty
import select
import signal
import tempfile
import termios
import time
import urllib.error
import urllib.request

URL = "postgresql://postgres:preview-test-only@127.0.0.1:5432/apiary_preview"
PASSWORD = "SmokeOnlySecret42!"
BASE = "http://127.0.0.1:7792"
with tempfile.TemporaryDirectory(prefix="apiary-guided-") as home:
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
        enter("external")
        expect("PostgreSQL connection URL: ")
        enter(URL, hidden=True)
        expect("Web login username [apiary]: ")
        enter("preview-user")
        expect("Password: ")
        enter(PASSWORD, hidden=True)
        expect("Type it again: ")
        enter(PASSWORD, hidden=True)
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
        print("Guided database and hidden login prompts, authentication and service isolation passed")
    except Exception:
        # Keep test credentials out of printed output even if a prompt regresses.
        print(transcript.decode(errors="replace").replace(URL, "[test URL]").replace(PASSWORD, "[test password]")[-5000:])
        raise
    finally:
        try:
            os.killpg(pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        os.waitpid(pid, 0)
        os.close(fd)
