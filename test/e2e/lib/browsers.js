// @ts-check
"use strict"

// Finds, builds for and launches the test browsers.

/**
 * @import { Mode } from "./types"
 * @typedef {Mode | "health" | "local"} LaunchMode Only a replay cuts the network.
 */

const { execFileSync, spawnSync } = require("node:child_process")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

const ROOT = path.join(__dirname, "..", "..", "..")
const BUILDS = path.join(ROOT, "artifacts", "e2e")
const VIEWPORT = { width: 1280, height: 900 }

// Nothing listens here, so whatever the harness lets through fails at once instead of reaching Roblox.
const DEAD_PROXY = "127.0.0.1:9"

/** @param {string[]} dirs */
const newest = (dirs) =>
	dirs
		.filter((file) => fs.existsSync(file))
		.map((file) => ({ file, time: fs.statSync(file).mtimeMs }))
		.toSorted((a, b) => b.time - a.time)[0]?.file

/**
 * Browsers fetched by @puppeteer/browsers into a cache folder: <cache>/<browser>/<build>/<...>/<exe>.
 * @param {string} cache
 * @param {string} browser
 * @param {string} exe
 * @returns {string[]}
 */
const cached = (cache, browser, exe) => {
	const dir = path.join(cache, browser)
	if (!fs.existsSync(dir)) {
		return []
	}

	return fs
		.readdirSync(dir)
		.flatMap((build) =>
			fs.existsSync(path.join(dir, build))
				? fs.readdirSync(path.join(dir, build)).map((sub) => path.join(dir, build, sub, exe))
				: [],
		)
}

/** @param {string[]} names */
const which = (names) => {
	for (const name of names) {
		try {
			const found = execFileSync(process.platform === "win32" ? "where" : "which", [name], {
				encoding: "utf8",
				stdio: ["ignore", "pipe", "ignore"],
			})
				.split(/\r?\n/)[0]
				?.trim()
			if (found) {
				return found
			}
		} catch {}
	}

	return null
}

const findChrome = () => {
	if (process.env["BTR_CHROME"]) {
		return process.env["BTR_CHROME"]
	}

	const home = os.homedir()
	const exe =
		process.platform === "win32"
			? "chrome.exe"
			: process.platform === "darwin"
				? "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
				: "chrome"
	const testBuilds = [
		...cached(path.join(home, ".cache", "rebtroblox-chrome"), "chrome", exe),
		...cached(path.join(home, ".cache", "puppeteer"), "chrome", exe),
	]

	const installed =
		process.platform === "win32"
			? [
					path.join(
						process.env["PROGRAMFILES"] ?? "C:\\Program Files",
						"Google\\Chrome\\Application\\chrome.exe",
					),
					path.join(process.env["LOCALAPPDATA"] ?? "", "Google\\Chrome\\Application\\chrome.exe"),
				]
			: process.platform === "darwin"
				? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
				: []

	return (
		newest(testBuilds) ??
		installed.find((file) => fs.existsSync(file)) ??
		which(["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"])
	)
}

const findFirefox = () => {
	if (process.env["BTR_FIREFOX"]) {
		return process.env["BTR_FIREFOX"]
	}

	const programs = process.env["PROGRAMFILES"] ?? "C:\\Program Files"
	const installed =
		process.platform === "win32"
			? [
					path.join(programs, "Firefox Developer Edition\\firefox.exe"),
					path.join(programs, "Firefox Nightly\\firefox.exe"),
					path.join(programs, "Mozilla Firefox\\firefox.exe"),
				]
			: process.platform === "darwin"
				? [
						"/Applications/Firefox Developer Edition.app/Contents/MacOS/firefox",
						"/Applications/Firefox.app/Contents/MacOS/firefox",
					]
				: []

	const exe = process.platform === "win32" ? "firefox.exe" : "firefox"

	return (
		installed.find((file) => fs.existsSync(file)) ??
		newest([
			...cached(path.join(os.homedir(), ".cache", "puppeteer"), "firefox", exe),
			...cached(path.join(os.homedir(), ".cache", "rebtroblox-firefox-ci"), "firefox", exe),
		]) ??
		which(["firefox-developer-edition", "firefox"])
	)
}

/**
 * A fresh folder every run: Chrome keeps an old service worker for a folder it has seen.
 * @param {"chrome" | "firefox"} target
 */
const build = (target) => {
	fs.mkdirSync(BUILDS, { recursive: true })

	// Older runs' builds, unless another run is still using one.
	for (const old of fs.readdirSync(BUILDS)) {
		const dir = path.join(BUILDS, old)
		if (Date.now() - fs.statSync(dir).mtimeMs > 3600e3) {
			fs.rmSync(dir, { recursive: true, force: true })
		}
	}

	const out = path.join(BUILDS, `${target}-${process.pid}-${Date.now()}`)
	const result = spawnSync(
		process.execPath,
		[path.join(ROOT, "dev", "build.js"), `--target=${target}`, `--out=${path.relative(ROOT, out)}`],
		{ cwd: ROOT, encoding: "utf8" },
	)

	if (result.status !== 0) {
		throw new Error(`the ${target} build failed:\n${result.stdout}${result.stderr}`)
	}

	return out
}

const loadPuppeteer = () => require("puppeteer-core")

/**
 * Replay runs in a throwaway profile with the network cut. Record and live need a signed-in profile.
 * @param {{ mode: LaunchMode, profile?: string | undefined }} options
 */
const launchChrome = async ({ mode, profile }) => {
	const executablePath = findChrome()
	if (!executablePath) {
		throw new Error("No Chrome found. Set BTR_CHROME to a Chrome or Chromium binary.")
	}

	const temp = fs.mkdtempSync(path.join(os.tmpdir(), "btr-e2e-chrome-"))
	const userDataDir = mode === "replay" ? temp : profile

	const args = [
		`--window-size=${VIEWPORT.width},${VIEWPORT.height + 100}`,
		"--no-first-run",
		"--disable-component-update",
		"--disable-background-timer-throttling",
		"--disable-backgrounding-occluded-windows",
		"--disable-renderer-backgrounding",
		// A fresh cache each run, so every response is seen and recorded rather than read from disk.
		`--disk-cache-dir=${path.join(temp, "cache")}`,
	]

	if (mode === "replay") {
		args.push(
			`--proxy-server=${DEAD_PROXY}`,
			"--proxy-bypass-list=<-loopback>",
			"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
		)
	}

	// Ubuntu runners stop chrome's sandbox from starting.
	if (process.env["CI"]) {
		args.push("--no-sandbox")
	}

	const browser = await loadPuppeteer().launch({
		executablePath,
		// Always headless: a visible window would take focus from whoever is using the machine.
		headless: true,
		pipe: true,
		enableExtensions: true,
		...(userDataDir ? { userDataDir } : {}),
		defaultViewport: VIEWPORT,
		args,
	})

	browser.once("disconnected", () => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 }))
	return { browser, executablePath }
}

/**
 * A replay sends its requests to `proxy`, which answers them, or to the dead one.
 * @param {{ mode: LaunchMode, proxy?: string | undefined }} options
 */
const launchFirefox = async ({ mode, proxy = DEAD_PROXY }) => {
	const executablePath = findFirefox()
	if (!executablePath) {
		throw new Error("No Firefox found. Set BTR_FIREFOX to a Firefox binary.")
	}

	const prefs = {
		// Open tabs keep running at full speed, as the tests share one window.
		"dom.min_background_timeout_value": 4,
		"dom.timeout.enable_budget_timer_throttling": false,
		"browser.tabs.remote.unloadDelayMs": 0,
		"extensions.webextensions.restrictedDomains": "",
	}

	if (mode === "replay") {
		Object.assign(prefs, {
			"network.proxy.type": 1,
			"network.proxy.http": proxy.split(":")[0],
			"network.proxy.http_port": Number(proxy.split(":")[1]),
			"network.proxy.ssl": proxy.split(":")[0],
			"network.proxy.ssl_port": Number(proxy.split(":")[1]),
			"network.proxy.share_proxy_settings": true,
			"network.proxy.no_proxies_on": "127.0.0.1",
		})
	}

	// Its own temporary profile and remote port, never the user's Firefox or another test one.
	const browser = await loadPuppeteer().launch({
		browser: "firefox",
		executablePath,
		// Always headless: a visible window would take focus from whoever is using the machine.
		headless: true,
		// The replay proxy answers HTTPS with its own certificate, the add-on's requests included.
		acceptInsecureCerts: mode === "replay",
		defaultViewport: VIEWPORT,
		args: ["--no-remote"],
		extraPrefsFirefox: prefs,
	})

	return { browser, executablePath }
}

module.exports = { build, launchChrome, launchFirefox, findChrome, findFirefox, VIEWPORT }
