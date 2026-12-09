"use strict"

// The only run of the chrome build in chrome. It is signed out, so only public pages are covered.

const { fork } = require("node:child_process")
const os = require("node:os")
const path = require("node:path")

const ROOT = path.join(__dirname, "..")
const OUT = "artifacts/.chrome-test"
const CACHE = path.join(os.homedir(), ".cache", "rebtroblox-chrome")

const PAGES = ["https://www.roblox.com/home", "https://www.roblox.com/games/920587237"]
// Long enough for the content script, page hooks and their first requests.
const SETTLE = 6000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const build = () =>
	new Promise((resolve, reject) => {
		const child = fork(path.join(__dirname, "build.js"), ["--target=chrome", `--out=${OUT}`], {
			stdio: "inherit",
		})
		child.on("exit", (code) => (code ? reject(new Error("chrome build failed")) : resolve()))
	})

// --channel=125 tests the oldest chrome the manifest allows.
const channel = process.argv.find((arg) => arg.startsWith("--channel="))?.split("=")[1] ?? "stable"

const chromePath = async () => {
	if (process.env.CHROME_PATH) {
		return { executablePath: process.env.CHROME_PATH, major: null }
	}

	if (!process.argv.includes("--install")) {
		throw new Error("Set CHROME_PATH to a chrome binary, or pass --install to fetch chrome for testing.")
	}

	const { Browser, detectBrowserPlatform, install, resolveBuildId } = await import("@puppeteer/browsers")
	const platform = detectBrowserPlatform()
	const buildId = await resolveBuildId(Browser.CHROME, platform, channel)
	const installed = await install({ browser: Browser.CHROME, buildId, cacheDir: CACHE })
	console.log(`chrome ${buildId}`)

	return { executablePath: installed.executablePath, major: Number(buildId.split(".")[0]) }
}

const main = async () => {
	const { executablePath, major } = await chromePath()
	await build()

	const extension = path.join(ROOT, OUT)
	// Ubuntu runners stop chrome's sandbox from starting.
	const args = process.env.CI ? ["--no-sandbox"] : []
	// Puppeteer installs through Extensions.loadUnpacked, which older chrome lacks.
	const flags = major !== null && major < 126

	if (flags) {
		args.push(`--disable-extensions-except=${extension}`, `--load-extension=${extension}`)
	}

	const { default: puppeteer } = await import("puppeteer-core")
	const browser = await puppeteer.launch({
		executablePath,
		headless: true,
		pipe: true,
		enableExtensions: flags ? true : [extension],
		args,
	})

	const problems = []
	const skipped = []

	try {
		const target = await browser.waitForTarget(
			(t) => t.type() === "service_worker" && t.url().endsWith("/js/background.js"),
			{ timeout: 15000 },
		)
		// Chrome 125's service worker never answers Puppeteer's evaluate, so an extension page reads instead.
		const extensionPage = await browser.newPage()
		await extensionPage.goto(`chrome-extension://${new URL(target.url()).host}/manifest.json`)
		const version = await extensionPage.evaluate(() => chrome.runtime.getManifest().version)
		console.log(`service worker up, version ${version}`)

		for (const url of PAGES) {
			const page = await browser.newPage()

			// The page world script reports its own failures as page errors.
			page.on("pageerror", (err) => {
				if (String(err?.stack ?? err).includes("chrome-extension://")) {
					problems.push(`${url}: ${String(err?.message ?? err)}`)
				}
			})

			try {
				await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 })
			} catch (err) {
				skipped.push(`${url}: ${err.message}`)
				await page.close()
				continue
			}

			await sleep(SETTLE)

			// The content script sets btr-loaded; the main bundle adds the hook stylesheet.
			const state = await page.evaluate(() => ({
				marked: document.documentElement.getAttribute("btr-loaded") === "true",
				bundle: !!document.querySelector("style[data-btr-hook]"),
				path: location.pathname,
			}))

			if (!state.marked || !state.bundle) {
				problems.push(
					`${url}: content script ${state.marked ? "ran" : "did not run"}, main bundle ${state.bundle ? "ran" : "did not run"}`,
				)
			}

			console.log(`${url} -> ${state.path}`)
			await page.close()
		}

		const log = await extensionPage.evaluate(() =>
			chrome.storage.local.get("errorLog").then((data) => data.errorLog ?? []),
		)

		for (const entry of log) {
			problems.push(`[${entry.where}] ${entry.message}${entry.count > 1 ? ` (x${entry.count})` : ""}`)
		}
	} finally {
		await browser.close()
	}

	for (const line of skipped) {
		console.log(`skipped ${line}`)
	}

	if (skipped.length === PAGES.length) {
		problems.push("every page was skipped, so nothing was tested")
	}

	if (problems.length) {
		console.error(`\n${problems.length} problem(s) in chrome:\n`)

		for (const line of problems) {
			console.error(`  ${line}`)
		}

		process.exitCode = 1
	} else {
		console.log("\nno errors in chrome")
	}
}

main().catch((err) => {
	console.error(err)
	process.exit(1)
})
