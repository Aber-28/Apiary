# Contributing and tests

```bash
git clone https://github.com/Aber-28/Apiary.git
cd apiary
npm test                         # end-to-end tests with the mock AI
APIARY_MOCK=1 npm start          # run the UI with a fake AI, no accounts needed
```

The tests start a real server and exercise: the delegation and message parsers, approvals (approve, partial, deny, stop, merge review), agent-to-agent messaging (including deadlock refusal), security checks, delegation and parallel sub-agents, stop and delete, persistence, saved agents, settings and connections (including that secrets are never returned), onboarding (service install with a fake systemctl, model lists, defaults), LAN mode, and a full git project with worktrees, merges, a push and cleanup.

## Guidelines

* Keep it dependency-free and build-step-free.
* Render all dynamic text with `textContent` (the `h()` helper does this).
* Add a test for every behaviour change.
* Keep the interface simple: one obvious action per screen.

## Documentation

The `docs/` folder is the source of the GitBook site (`docs/SUMMARY.md` is the table of contents). Edit it here; GitBook Git Sync publishes it (`gitbook-docs.yaml` maps this folder to the site).

## Tests

`npm test` runs every test file, each in its own process, a few at a time (`test/run.mjs`). `npm test -- telegram` (or `node test/run.mjs telegram`) runs only the files whose name contains that word. New areas get their own `test/<area>.test.mjs` file built on `test/harness.mjs`, which gives each file a fresh data folder, an engine using the mock AI, and a server.

`test/browser.smoke.mjs` opens the map, a support ticket and the dashboard in a real browser. CI runs it in its own job. Locally it needs Playwright (`npm install --no-save playwright` and `npx playwright install chromium`), or set `CHROME_PATH` to a Chrome you already have; without either it skips itself.

## Screenshots

The pictures in `docs/images` (and the tour GIF) are made by `scripts/docs-screenshots.mjs`. It starts a throw-away Apiary with made-up projects, agents and documentation-range addresses, takes the screenshots in light, dark, Glass, Matrix and phone sizes, and builds `demo.gif` with ffmpeg. Run it after a visible change:

```bash
CHROME_PATH=/usr/bin/google-chrome node scripts/docs-screenshots.mjs
```

It needs Playwright (as above) and, for the GIF, `ffmpeg`. Nothing real is touched and no AI is called.
