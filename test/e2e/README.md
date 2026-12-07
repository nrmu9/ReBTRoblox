# Browser tests

Real Roblox pages in a headless browser with a fresh build of the extension, checking that ReBTRoblox's parts appear and that nothing it runs logs an error.

```sh
npm run e2e                      # every test, Chrome, replayed from the recordings
npm run e2e -- profile game      # tests whose name contains "profile" or "game"
npm run e2e -- --browser=firefox # or --browser=both
npm run e2e:record -- profile    # record again, against the real site (Chrome only)
npm run e2e:live                 # the real site, nothing recorded
```

Other flags: `--jobs=4` (tests at a time), `--timeout=30` (seconds per test), `--verbose` (full lists), `--trace` (every request's fate and the console in `.output/<browser>/<test>.trace.txt`), `--update-baselines`, `--list`, `--no-retry`.

In replay, tests that fail alongside others run again one at a time. One that passes then shows as `ok*` with its first failure, and the summary counts it as "only alone". Its earlier failure came from a busy machine rather than a bug.

## Modes and safety

- **replay** (default): every request is answered from `test/e2e/.recordings/`. The browser's network is cut (a dead proxy), so nothing reaches Roblox. A Roblox request with no recording fails its test within a second and is listed with the command that records it.
- **record** and **live** need a signed-in Chrome profile in `BTR_PROFILE` (or `--profile=<dir>`), not open in another Chrome. Use an alt account. Before a run, that profile's Roblox site storage (not cookies) is cleared, so it starts like a replay does.
- In every mode, a request that isn't a GET or HEAD is never sent unless it's a known read-only lookup (`READ_POSTS` in `lib/policy.js`) or telemetry (`SINKS`, answered with `{}`). Any other write to Roblox is blocked and fails the test that caused it, or the run when the background made it.
- Recordings hold a real account's pages, so they are gitignored and never committed. Response headers are cut to a short list (no cookies or tokens) and CSRF tokens in pages are replaced.

Chrome is found in `BTR_CHROME`, then `~/.cache/rebtroblox-chrome` and `~/.cache/puppeteer`, then the usual install places. Firefox is found in `BTR_FIREFOX`, then Developer Edition, Nightly and release. Each run builds into its own folder under `artifacts/e2e/` and uses a throwaway browser profile.

Firefox replays Chrome's recordings. WebDriver BiDi can't see the add-on's own requests in Firefox, from its background or its content scripts, so there they hit the cut network and features that need an answer don't appear. Tests wrap what depends on one in `t.needsOwnRequests(...)`, which leaves it out there.

## Adding a test

Add an entry to a file in `tests/` (each exports one test or a list), then record it:

```js
{
	name: "inventory",
	async run(t) {
		await t.open("/users/156/inventory")
		await t.expectLoaded([".btr-inventory-search"]) // also checks the extension loaded
		await t.click(".btr-some-button")
		await t.screenshot("page", { diff: 0.01 }) // compared with a stored baseline, if there is one
	},
}
```

`t` also has `expect`, `expectNone`, `dispatch(type, detail)` (a CustomEvent on document), `count`, `text`, `sleep`, `fail`, and `t.page` (Puppeteer). To let a test make a write, fake it: `const calls = t.fake(urlPart | RegExp, { json: {...} }, { method: "POST" })`. The fake answers it without sending it, and `calls` lists each one. The answer may be a function of `{ method, url, body }` that returns null to let a request through. `t.slow(urlPart | RegExp, ms)` holds back the answers to matching requests. After each test the runner also fails it for page errors from extension code and for entries in the extension's error log.
