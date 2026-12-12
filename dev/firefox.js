"use strict"

// Firefox's Xray wrappers break code that works in node and chrome. Only a run in Firefox shows it.

const { fork } = require("node:child_process")
const os = require("node:os")
const path = require("node:path")

const ROOT = path.join(__dirname, "..")
const OUT = "artifacts/.firefox-test-ci"
const CACHE = path.join(os.homedir(), ".cache", "rebtroblox-firefox-ci")

const PAGES = ["https://www.roblox.com/home", "https://www.roblox.com/games/920587237"]
// Long enough for the content script, page hooks and their first requests.
const SETTLE = 8000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const build = () =>
	new Promise((resolve, reject) => {
		const child = fork(path.join(__dirname, "build.js"), ["--target=firefox", `--out=${OUT}`], {
			stdio: "inherit",
		})
		child.on("exit", (code) => (code ? reject(new Error("firefox build failed")) : resolve()))
	})

// --channel=esr_140.0esr tests the oldest firefox the manifest allows.
const channel = process.argv.find((arg) => arg.startsWith("--channel="))?.split("=")[1] ?? "stable"

const firefoxPath = async () => {
	if (process.env.FIREFOX_PATH) {
		return process.env.FIREFOX_PATH
	}

	if (!process.argv.includes("--install")) {
		throw new Error("Set FIREFOX_PATH to a firefox binary, or pass --install to fetch firefox.")
	}

	const { Browser, detectBrowserPlatform, install, resolveBuildId } = await import("@puppeteer/browsers")
	const platform = detectBrowserPlatform()
	const buildId = channel.includes("_") ? channel : await resolveBuildId(Browser.FIREFOX, platform, channel)
	const installed = await install({ browser: Browser.FIREFOX, buildId, cacheDir: CACHE })
	console.log(`firefox ${buildId}`)

	return installed.executablePath
}

const main = async () => {
	const executablePath = await firefoxPath()

	await build()

	const { default: puppeteer } = await import("puppeteer-core")
	// Its own instance, even when a firefox of the same install is already open.
	const browser = await puppeteer.launch({
		browser: "firefox",
		executablePath,
		headless: true,
		args: ["--no-remote"],
	})

	const problems = []
	const skipped = []
	let visited = 0

	try {
		await browser.installExtension(path.join(ROOT, OUT))

		// Roblox pages often never fire load under WebDriver BiDi, so wait for commit.
		const visit = async (url) => {
			const page = await browser.newPage()

			page.on("pageerror", (err) => {
				if (String(err?.stack ?? err).includes("moz-extension://")) {
					problems.push(`${url}: ${String(err?.message ?? err)}`)
				}
			})

			try {
				await page.goto(url, { waitUntil: "commit", timeout: 30000 })
			} catch (err) {
				skipped.push(`${url}: ${err.message}`)
				await page.close()
				return null
			}

			await sleep(SETTLE)
			visited++
			return page
		}

		for (const url of PAGES) {
			const page = await visit(url)
			if (!page) {
				continue
			}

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

		// The background is unreachable here, so the panel's log is read. Home needs a sign-in.
		const page = await visit(PAGES[1])
		const reloaded =
			page &&
			(await page
				.evaluate(() => sessionStorage.setItem("btr-settings-open", "advanced"))
				.then(() => page.reload({ waitUntil: "commit", timeout: 30000 }))
				.then(
					() => true,
					(err) => {
						skipped.push(`${PAGES[1]} (settings panel): ${err.message}`)
						return false
					},
				))

		if (page && reloaded) {
			await sleep(SETTLE)

			const log = await page.evaluate(() => {
				const summary = document.querySelector(".btr-error-log-summary")?.textContent ?? null
				const entries = [...document.querySelectorAll(".btr-error-log-list > li")].map((li) =>
					li.textContent.replace(/\s+/g, " ").trim(),
				)
				return { summary, entries }
			})

			if (log.summary === null) {
				problems.push("the settings panel did not open, so the error log could not be read")
			} else if (log.summary !== "No errors") {
				problems.push(`error log: ${log.summary}`, ...log.entries.map((entry) => `  ${entry}`))
			}
		}

		await page?.close()
	} finally {
		await browser.close()
	}

	for (const line of skipped) {
		console.log(`skipped ${line}`)
	}

	if (!visited) {
		problems.push("every page was skipped, so nothing was tested")
	}

	if (problems.length) {
		console.error(`\n${problems.length} problem(s) in firefox:\n`)

		for (const line of problems) {
			console.error(`  ${line}`)
		}

		process.exitCode = 1
	} else {
		console.log("\nno errors in firefox")
	}
}

main().catch((err) => {
	console.error(err)
	process.exit(1)
})
