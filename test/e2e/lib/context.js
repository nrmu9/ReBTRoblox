"use strict"

// What a test gets as `t`: its page, waits that end early once the run is doomed, fakes and screenshots.

const fs = require("node:fs")
const path = require("node:path")
const { diffImages } = require("./image")

const ORIGIN = "https://www.roblox.com"
const OUTPUT = path.join(__dirname, "..", ".output")
const BASELINES = path.join(__dirname, "..", ".recordings", "baselines")
const EXTENSION_URL = /(?:chrome|moz)-extension:\/\//
// A missing response usually comes with siblings. Waiting this long lists them all at once.
const PROBLEM_GRACE = 750

class TestFailure extends Error {}

class Context {
	constructor({ test, run }) {
		this.name = test.name
		this.run = run
		this.mode = run.mode
		this.browserName = run.browserName
		this.fakes = []
		this.slows = []
		this.missing = new Set()
		// Unrecorded images and sites outside Roblox, which fail quietly.
		this.offsite = new Set()
		this.writes = []
		this.errors = []
		this.paths = new Set()
		this.pages = []
		this.served = 0
		this.fuzzy = 0
		this.started = Date.now()
		this.aborter = new AbortController()
		this.page = null
		// With --trace, every request's fate, failed loads and console errors, saved to .output.
		this.trace = run.trace ? [] : null
	}

	saveTrace() {
		if (this.trace) {
			const dir = path.join(OUTPUT, this.browserName)
			fs.mkdirSync(dir, { recursive: true })
			fs.writeFileSync(path.join(dir, `${this.name}.trace.txt`), this.trace.join("\n"))
		}
	}

	get signal() {
		return this.aborter.signal
	}

	onProblem() {
		if (!this.problemTimer) {
			this.problemTimer = setTimeout(
				() => this.aborter.abort(new TestFailure("stopped early")),
				PROBLEM_GRACE,
			)
		}
	}

	fail(message) {
		throw new TestFailure(message)
	}

	/**
	 * Answers matching requests with `response` ({ status, json | body, headers }) instead of sending them.
	 * It may be a function of { method, url, body } that returns null to pass a request on. body is null where the browser hides it.
	 * The only way a test may let a write through. Returns the list of calls it answered.
	 */
	fake(match, response = {}, { method } = {}) {
		const rule = { match, method, response, calls: [] }
		this.fakes.push(rule)
		return rule.calls
	}

	/** Holds back the answers to matching requests from this test's pages by `ms`. */
	slow(match, ms, { method } = {}) {
		this.slows.push({ match, method, ms })
	}

	async newPage() {
		const page = await this.run.newPage(this)
		this.pages.push(page)

		page.on("pageerror", (err) => {
			const text = String(err?.stack ?? err)
			if (EXTENSION_URL.test(text)) {
				this.errors.push(`page error: ${text.split("\n").slice(0, 3).join(" | ")}`)
			}
		})

		if (this.trace) {
			page.on("requestfailed", (request) =>
				this.trace.push(
					`failed      ${request.method()} ${request.url()} ${request.failure()?.errorText ?? ""}`,
				),
			)
		}

		page.on("console", (msg) => {
			const where = msg.location()?.url ?? ""
			if (this.trace && (msg.type() === "error" || msg.type() === "warn")) {
				this.trace.push(`console     ${msg.type()} ${msg.text().slice(0, 300)} ${where}`)
			}

			// By where it was logged: the text alone also matches CSP reports, which list extension origins.
			if (msg.type() === "error" && EXTENSION_URL.test(where)) {
				this.errors.push(`console: ${msg.text().slice(0, 300)}`)
			}
		})

		return page
	}

	/** Opens a roblox.com path (or full address) in this test's page, which it makes on first use. */
	async open(address, { waitUntil = "domcontentloaded" } = {}) {
		this.page ??= await this.newPage()
		const url = address.startsWith("http") ? address : `${ORIGIN}${address}`

		// Roblox pages often never fire load under WebDriver BiDi, so Firefox waits for the commit.
		const until =
			this.browserName === "firefox" && waitUntil === "domcontentloaded" ? "commit" : waitUntil
		await this.race(this.page.goto(url, { waitUntil: until, timeout: this.run.timeout }))
		this.paths.add(new URL(this.page.url()).pathname)

		return this.page
	}

	race(promise) {
		const signal = this.signal
		if (signal.aborted) {
			return Promise.reject(signal.reason)
		}

		return new Promise((resolve, reject) => {
			const stop = () => reject(signal.reason)
			signal.addEventListener("abort", stop, { once: true })
			promise
				.finally(() => signal.removeEventListener("abort", stop))
				.then(resolve)
				.catch(reject)
		})
	}

	/** Waits until every selector matches something, then fails listing those that never did. */
	async expect(selectors, { timeout = this.run.waitTimeout, page = this.page, visible = false } = {}) {
		const list = Array.isArray(selectors) ? selectors : [selectors]
		const results = await this.race(
			Promise.all(
				list.map((selector) =>
					page
						.waitForSelector(selector, { timeout, visible, signal: this.signal })
						.then(() => null)
						.catch(() => selector),
				),
			),
		)

		const missing = results.filter(Boolean)
		if (missing.length) {
			this.fail(`not found on ${new URL(page.url()).pathname}:\n      ${missing.join("\n      ")}`)
		}
	}

	/** The content script marks the page, and the main bundle adds its hook stylesheet. */
	async expectLoaded(more = [], options = {}) {
		await this.expect(['html[btr-loaded="true"]', "style[data-btr-hook]", ...more], options)
	}

	/** Waits until the page has had no requests out for a moment. A page that keeps polling only costs the wait. */
	async settle({ page = this.page, idle = 500 } = {}) {
		await this.race(page.waitForNetworkIdle({ idleTime: idle, timeout: this.run.waitTimeout })).catch(
			(error) => {
				if (this.signal.aborted) {
					throw error
				}
			},
		)
	}

	/**
	 * Selectors that need an answer to one of the extension's own requests. Firefox never shows those to
	 * the tests, so in a replay there they get none.
	 */
	needsOwnRequests(...selectors) {
		return this.browserName === "firefox" && this.mode === "replay" ? [] : selectors
	}

	/** Fails if any selector matches right now. */
	async expectNone(selectors, { page = this.page } = {}) {
		const list = Array.isArray(selectors) ? selectors : [selectors]
		const present = []

		for (const selector of list) {
			if (await page.$(selector)) {
				present.push(selector)
			}
		}

		if (present.length) {
			this.fail(`should not be on the page:\n      ${present.join("\n      ")}`)
		}
	}

	async click(selector, { page = this.page } = {}) {
		await this.expect(selector, { page })
		await page.$eval(selector, (el) => el.click())
	}

	/** A CustomEvent on document, which the content script hears too. */
	async dispatch(type, detail, { page = this.page } = {}) {
		await page.evaluate(
			(type, detail) => document.dispatchEvent(new CustomEvent(type, { detail })),
			type,
			detail,
		)
	}

	async count(selector, { page = this.page } = {}) {
		return page.$$eval(selector, (els) => els.length)
	}

	async text(selector, { page = this.page } = {}) {
		return page.$eval(selector, (el) => el.textContent.replace(/\s+/g, " ").trim())
	}

	sleep(ms) {
		return this.race(new Promise((resolve) => setTimeout(resolve, ms)))
	}

	/**
	 * Saves a screenshot to .output. With `diff` (the share of pixels allowed to change, e.g. 0.01) it is
	 * compared with a stored baseline, and --update-baselines stores it as the new one.
	 */
	async screenshot(name, { diff, page = this.page, selector, fullPage = false } = {}) {
		const file = `${this.name}-${name}.png`
		const outDir = path.join(OUTPUT, this.browserName)
		fs.mkdirSync(outDir, { recursive: true })

		const target = selector ? await page.$(selector) : page
		if (!target) {
			this.fail(`nothing to screenshot: ${selector}`)
		}

		// Opening transitions (the panels scale in) would otherwise be caught part way.
		await page
			.evaluate(() =>
				Promise.race([
					Promise.all(
						document.getAnimations().map((animation) => animation.finished.catch(() => {})),
					),
					new Promise((resolve) => setTimeout(resolve, 2000)),
				]),
			)
			.catch(() => {})

		const image = Buffer.from(await target.screenshot({ fullPage }))
		fs.writeFileSync(path.join(outDir, file), image)

		const baselineDir = path.join(BASELINES, this.browserName)
		const baseline = path.join(baselineDir, file)

		if (this.run.updateBaselines) {
			fs.mkdirSync(baselineDir, { recursive: true })
			fs.writeFileSync(baseline, image)
			return
		}

		if (diff === undefined || !fs.existsSync(baseline)) {
			return
		}

		const result = await diffImages(page, fs.readFileSync(baseline), image)
		if (result.diff) {
			fs.writeFileSync(
				path.join(outDir, `${this.name}-${name}.diff.png`),
				Buffer.from(result.diff, "base64"),
			)
		}

		if (result.share > diff) {
			this.fail(
				`screenshot ${name} differs from its baseline: ${(result.share * 100).toFixed(2)}% of pixels` +
					` (allowed ${(diff * 100).toFixed(2)}%), see .output/${this.browserName}/${this.name}-${name}.diff.png`,
			)
		}
	}
}

module.exports = { Context, TestFailure }
