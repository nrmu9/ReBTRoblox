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

- **replay** (default): every request is answered from `test/e2e/.recordings/`. The browser's network is cut (Chrome's by a dead proxy, Firefox's by the harness's proxy, which sends nothing on), so nothing reaches Roblox. A Roblox request with no recording fails its test within a second and is listed with the command that records it.
- **record** and **live** need a signed-in Chrome profile in `BTR_PROFILE` (or `--profile=<dir>`), not open in another Chrome. Use an alt account. Before a run, that profile's Roblox site storage (not cookies) is cleared, so it starts like a replay does.
- In every mode, a request that isn't a GET or HEAD is never sent unless it's a known read-only lookup (`READ_POSTS` in `lib/policy.js`) or telemetry (`SINKS`, answered with `{}`). Any other write to Roblox is blocked and fails the test that caused it, or the run when the background made it.
- Recordings hold a real account's pages, so they are gitignored and never committed. Response headers are cut to a short list (no cookies or tokens) and CSRF tokens in pages are replaced.

Chrome is found in `BTR_CHROME`, then `~/.cache/rebtroblox-chrome` and `~/.cache/puppeteer`, then the usual install places. Firefox is found in `BTR_FIREFOX`, then Developer Edition, Nightly and release. Each run builds into its own folder under `artifacts/e2e/` and uses a throwaway browser profile.

Firefox replays Chrome's recordings. WebDriver BiDi can't see the add-on's own requests in Firefox, so a replay sends all of Firefox's traffic to a small proxy in the harness (`lib/proxy.js`) instead of the dead one. It takes the TLS off HTTPS with a throwaway self-signed certificate made by `openssl` at the start of the run (`BTR_OPENSSL` picks one; on Windows Git's own is found too), which Firefox accepts as it runs with `acceptInsecureCerts`. Each request is then answered by the same rules as Chrome's. Each test's pages open in their own container with its own proxy port, so its pages' and content scripts' requests are its own. The background's come to the main port and belong to no test, as in Chrome. Hosts that aren't Roblox's and have no recording get no tunnel and fail at once, which covers Firefox's own traffic.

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

`t` also has `expect`, `expectNone`, `dispatch(type, detail)` (a CustomEvent on document), `count`, `text`, `sleep`, `fail`, and `t.page` (Puppeteer). To let a test make a write, fake it: `const calls = t.fake(urlPart | RegExp, { json: {...} }, { method: "POST" })`. The fake answers it without sending it, and `calls` lists each one. The answer may be a function of `{ method, url, body }` that returns null to let a request through. `t.slow(urlPart | RegExp, ms)` holds back the answers to matching requests. After each test the runner also fails it for page errors from extension code and for entries in the extension's error log. In Firefox that includes errors from crossing between the page and a content script (`Permission denied to access property "then"` and the like), which name no file.
A test that needs the add-on's storage as installed sets `freshStorage: true` and runs before the others, alone. Chrome tests can also reach the background with `t.run.inBackground(fn, ...args)` and `t.run.extensionStorage()`, which Firefox runs don't have: check `t.run.browserName === "chrome"` first. `npm run typecheck` checks the harness and the tests against `lib/types.d.ts` and Puppeteer's types. Gamejoin lookups come from the background and take any running test's fake, so fake them with `fakeJoins(t, placeId, answer)` from `lib/joins.js`, which answers one place only.
