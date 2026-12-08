// @ts-check
"use strict"

// Browser tests: one browser per run, tests in parallel pages, every request replayed or recorded.

/**
 * @import { Browser, EvaluateFunc, Frame, WebWorker } from "puppeteer-core"
 * @import { BrowserName, LogEntry, Mode, Run, Test } from "./lib/types"
 * @import { ReplayProxy } from "./lib/proxy"
 */

const fs = require("node:fs")
const path = require("node:path")
const { setTimeout: delay } = require("node:timers/promises")
const { build, launchChrome, launchFirefox } = require("./lib/browsers")
const { Context, TestFailure, saveTrace } = require("./lib/context")
const { Network } = require("./lib/network")
const { startProxy } = require("./lib/proxy")
const { Recordings, RECORDINGS_DIR } = require("./lib/recordings")

const TESTS_DIR = path.join(__dirname, "tests")
// The content script reports errors to the background through a message, which takes a moment.
const LOG_SETTLE = 400
// Recording waits longer, so requests a page makes after its checks pass are kept too.
const RECORD_SETTLE = 4000
const ROBLOX_ORIGINS = ["https://www.roblox.com", "https://create.roblox.com"]
// Everything but cookies, which hold the sign-in.
const KEPT_OUT_STORAGE = "local_storage,indexeddb,cache_storage,service_workers"
const SHOWN = process.argv.includes("--verbose") ? Infinity : 12

const args = process.argv.slice(2)
/** @param {string} name */
const flag = (name) => args.includes(`--${name}`)
/**
 * @template {string | undefined} F
 * @param {string} name
 * @param {F} fallback
 */
const option = (name, fallback) =>
	args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback

/** @type {Mode} */
const mode = flag("record") ? "record" : flag("live") ? "live" : "replay"
const browserOption = option("browser", "chrome")
/** @type {BrowserName[]} */
const browsers =
	browserOption === "both"
		? ["chrome", "firefox"]
		: browserOption === "chrome" || browserOption === "firefox"
			? [browserOption]
			: []
const jobs = Number(option("jobs", "2"))
const retry = !flag("no-retry")
const timeout = Number(option("timeout", mode === "replay" ? "30" : "60")) * 1000
const filters = args.filter((arg) => !arg.startsWith("--"))
const verbose = flag("verbose")
const profile = option("profile", process.env["BTR_PROFILE"])

/** @param {number} since */
const elapsed = (since) => `${((Date.now() - since) / 1000).toFixed(1)}s`
/** @param {string} text */
const indent = (text) => text.replace(/\n/g, "\n      ")

/** @returns {Test[]} */
const loadTests = () => {
	/** @type {Test[]} */
	const tests = fs
		.readdirSync(TESTS_DIR)
		.filter((file) => file.endsWith(".js"))
		.toSorted()
		.flatMap((file) => [require(path.join(TESTS_DIR, file))].flat())

	const names = new Set()
	for (const test of tests) {
		if (names.has(test.name)) {
			throw new Error(`two tests are called ${test.name}`)
		}
		names.add(test.name)
	}

	return filters.length ? tests.filter((test) => filters.some((part) => test.name.includes(part))) : tests
}

/**
 * @param {string} title
 * @param {Iterable<string>} lines
 */
const listed = (title, lines) => {
	/** @type {Map<string, number>} */
	const counts = new Map()
	for (const line of lines) {
		counts.set(line, (counts.get(line) ?? 0) + 1)
	}

	const list = [...counts].map(([line, count]) => (count > 1 ? `${line} (x${count})` : line))
	const more = list.length > SHOWN ? `\n... and ${list.length - SHOWN} more` : ""
	return `${title}:\n${list.slice(0, SHOWN).join("\n")}${more}`
}

/** @param {Context} ctx */
const problemsOf = (ctx) => {
	const problems = []

	if (ctx.writes.length) {
		problems.push(
			listed("blocked writes (fake them with t.fake if the test means to make them)", ctx.writes),
		)
	}

	if (ctx.missing.size) {
		problems.push(listed(`not in the recording (npm run e2e:record -- ${ctx.name})`, ctx.missing))
	}

	if (ctx.errors.length) {
		problems.push(listed("extension errors on the page", new Set(ctx.errors)))
	}

	return problems
}

/** @param {LogEntry} entry */
const logLine = (entry) =>
	`[${entry.where}] ${entry.page ?? ""} ${entry.message}${entry.count > 1 ? ` (x${entry.count})` : ""}`

/**
 * @typedef {object} Settings
 * @property {Mode} mode
 * @property {number} timeout In ms, per test.
 * @property {number} waitTimeout In ms, per wait for the page.
 * @property {boolean} updateBaselines
 * @property {boolean} trace
 */

/**
 * @typedef {object} Result
 * @property {string} name
 * @property {string[]} problems
 * @property {string[]} notes
 * @property {number} time
 * @property {number} served
 * @property {number} fuzzy
 * @property {string} [alone] Set when it passed alone after failing alongside others: the first failure's line.
 */

/** The settings and steps both browsers' runs share. */
class BaseRun {
	/**
	 * @param {Browser} browser
	 * @param {Network} network
	 * @param {Settings} settings
	 */
	constructor(browser, network, { mode, timeout, waitTimeout, updateBaselines, trace }) {
		this.browser = browser
		this.network = network
		this.mode = mode
		this.timeout = timeout
		this.waitTimeout = waitTimeout
		this.updateBaselines = updateBaselines
		this.trace = trace
	}

	/**
	 * After each test, once its pages are closed.
	 * @param {Context} _ctx
	 */
	async endTest(_ctx) {}
}

/** @param {Frame} frame */
const frameId = (frame) => {
	// Puppeteer keeps CDP's frame id on the frame without a public name for it.
	const id = /** @type {{ _id?: unknown }} */ (frame)._id
	if (typeof id !== "string") {
		throw new Error("Puppeteer's frames no longer carry _id")
	}
	return id
}

class ChromeRun extends BaseRun {
	browserName = /** @type {const} */ ("chrome")
	/** @type {string | undefined} */
	extensionId = undefined
	/** @type {WebWorker | null} */
	workerHandle = null

	/** @param {string} extensionDir */
	async start(extensionDir) {
		await this.network.attachChrome(this.browser)

		// A signed-in profile keeps Roblox's and our page caches. Without them it starts like a replay does.
		if (this.network.mode !== "replay") {
			const page = await this.browser.newPage()
			const session = await page.createCDPSession()
			for (const origin of ROBLOX_ORIGINS) {
				await session.send("Storage.clearDataForOrigin", { origin, storageTypes: KEPT_OUT_STORAGE })
			}
			await page.close()
		}

		this.extensionId = (await this.browser.installExtension(extensionDir)).id
		await this.worker()
	}

	async worker() {
		if (this.workerHandle) {
			return this.workerHandle
		}

		const target = await this.browser.waitForTarget(
			(t) =>
				t.type() === "service_worker" &&
				t.url().startsWith(`chrome-extension://${this.extensionId}/`),
			{ timeout: 15000 },
		)
		this.workerHandle = await target.worker()
		if (!this.workerHandle) {
			throw new Error("the extension's service worker target has no worker")
		}
		return this.workerHandle
	}

	/** @returns {Promise<LogEntry[]>} */
	async readLog() {
		const log = await this.inBackground(() =>
			chrome.storage.local.get("errorLog").then((data) => data["errorLog"] ?? []),
		)
		return /** @type {LogEntry[]} */ (log)
	}

	/**
	 * Runs fn in the service worker.
	 * @template {unknown[]} P
	 * @template {EvaluateFunc<P>} F
	 * @param {F} fn
	 * @param {P} args
	 * @returns {Promise<Awaited<ReturnType<F>>>}
	 */
	async inBackground(fn, ...args) {
		try {
			return await (await this.worker()).evaluate(fn, ...args)
		} catch {
			// The worker was stopped and started again since.
			this.workerHandle = null
			return (await this.worker()).evaluate(fn, ...args)
		}
	}

	/** chrome.storage.local through the service worker. */
	extensionStorage() {
		return {
			/** @param {string} key */
			get: (key) =>
				this.inBackground((key) => chrome.storage.local.get(key).then((data) => data[key]), key),
			/** @param {Record<string, unknown>} items */
			set: (items) => this.inBackground((items) => chrome.storage.local.set(items), items),
			/** @param {string} key */
			remove: (key) => this.inBackground((key) => chrome.storage.local.remove(key), key),
		}
	}

	/** @param {Context} ctx */
	async newPage(ctx) {
		const page = await this.browser.newPage({ type: "window" })
		this.network.claimFrame(frameId(page.mainFrame()), ctx)
		page.on("frameattached", (frame) => this.network.claimFrame(frameId(frame), ctx))

		if (this.network.mode === "record") {
			await page.setCacheEnabled(false)
		}

		return page
	}
}

class FirefoxRun extends BaseRun {
	browserName = /** @type {const} */ ("firefox")

	/**
	 * @param {Browser} browser
	 * @param {Network} network
	 * @param {ReplayProxy | null} proxy
	 * @param {Settings} settings
	 */
	constructor(browser, network, proxy, settings) {
		super(browser, network, settings)
		this.proxy = proxy
		/** @type {Map<Context, Promise<{ port: { close(): void }, context: import("puppeteer-core").BrowserContext }>>} */
		this.contexts = new Map()
	}

	/** @param {string} extensionDir */
	async start(extensionDir) {
		await this.browser.installExtension(extensionDir)
	}

	/**
	 * In a replay, each test's pages get a container that sends them to the test's own proxy port. The
	 * add-on's content scripts fetch in their page's container, so the proxy can tell whose request it is.
	 * @param {Context} ctx
	 */
	async contextOf(ctx) {
		const proxy = this.proxy
		if (!proxy) {
			return this.browser
		}

		let entry = this.contexts.get(ctx)
		if (!entry) {
			entry = (async () => {
				const port = await proxy.listen(ctx)
				const context = await this.browser.createBrowserContext({ proxyServer: port.address })
				return { port, context }
			})()
			this.contexts.set(ctx, entry)
		}

		return (await entry).context
	}

	/** @param {Context} ctx */
	async newPage(ctx) {
		// A window each, as in Chrome: a background tab is hidden, and the item preview waits until it isn't.
		const page = await (await this.contextOf(ctx)).newPage({ type: "window" })
		// The proxy sees request bodies, which BiDi hides, so in a replay it answers the pages too.
		if (!this.proxy) {
			await this.network.attachFirefoxPage(page, ctx)
		}
		return page
	}

	/**
	 * @override
	 * @param {Context} ctx
	 */
	async endTest(ctx) {
		const entry = this.contexts.get(ctx)
		if (entry) {
			this.contexts.delete(ctx)
			const { port, context } = await entry
			await context.close().catch(() => {})
			port.close()
		}
	}

	// The add-on's background is out of reach here, so its log is read from the settings panel.
	/** @returns {Promise<null>} */
	async readLog() {
		return null
	}
}

/**
 * @param {Test} test
 * @param {Run} run
 * @param {Network} network
 * @param {Recordings} recordings
 * @returns {Promise<Result>}
 */
const runTest = async (test, run, network, recordings) => {
	const ctx = new Context({ test, run })
	const started = Date.now()
	network.add(ctx)

	if (mode === "record") {
		recordings.begin(test.name)
	}

	/** @type {unknown} */
	let failure = null
	/** @type {NodeJS.Timeout | undefined} */
	let timer

	try {
		/** @type {Promise<never>} */
		const limit = new Promise((_, reject) => {
			timer = setTimeout(() => {
				ctx.aborter.abort(new TestFailure("timed out"))
				reject(new TestFailure(`timed out after ${timeout / 1000}s`))
			}, test.timeout ?? timeout)
		})

		await Promise.race([test.run(ctx), limit])
		await delay(mode === "record" ? RECORD_SETTLE : LOG_SETTLE)
	} catch (err) {
		failure = err
	} finally {
		clearTimeout(timer)
		clearTimeout(ctx.problemTimer)
	}

	const problems = problemsOf(ctx)

	// "stopped early" only means the problems above made the test give up.
	if (failure && !(failure instanceof TestFailure && ctx.signal.aborted && problems.length)) {
		problems.unshift(
			failure instanceof TestFailure
				? failure.message
				: String((failure instanceof Error && failure.stack) || failure),
		)
	}

	const log = await run.readLog()
	if (log) {
		const ours = log.filter((entry) => entry.at >= ctx.started && entry.page && ctx.paths.has(entry.page))
		if (ours.length) {
			problems.push(listed("extension error log", ours.map(logLine)))
		}
	}

	await Promise.all(ctx.pages.map((page) => page.close().catch(() => {})))
	await run.endTest(ctx)
	network.remove(ctx)
	ctx.saveTrace()

	if (mode === "record") {
		recordings.save(test.name)
	}

	const notes = ctx.offsite.size
		? [
				listed(
					"note: not recorded, answered with an error (images and sites outside Roblox)",
					ctx.offsite,
				),
			]
		: []
	return {
		name: test.name,
		problems,
		notes,
		time: Date.now() - started,
		served: ctx.served,
		fuzzy: ctx.fuzzy,
	}
}

/** @param {Result} result */
const report = (result) => {
	const status = result.problems.length ? "FAIL" : result.alone ? "ok* " : "ok  "
	const served =
		mode === "replay"
			? `, ${result.served} replayed${result.fuzzy ? `, ${result.fuzzy} loosely` : ""}`
			: ""
	console.log(`  ${status}  ${result.name} (${(result.time / 1000).toFixed(1)}s${served})`)

	if (result.alone) {
		console.log(`      passed alone; alongside others: ${result.alone}`)
	}

	for (const problem of verbose ? [...result.problems, ...result.notes] : result.problems) {
		console.log(`      ${indent(problem)}`)
	}
}

/**
 * Firefox: opens the settings panel's error log, the only view of the background it gives.
 * @param {FirefoxRun} run
 * @param {Network} network
 */
const firefoxLog = async (run, network) => {
	const ctx = new Context({ test: { name: "_errorlog" }, run })
	network.add(ctx)

	try {
		await ctx.open("/home")
		await ctx.expect("body")
		await ctx.dispatch("btr-open-settings", "advanced")
		await ctx.expect(".btr-error-log-summary")
		await ctx.sleep(1000)
		const summary = await ctx.text(".btr-error-log-summary")
		const entries = await ctx.page.$$eval(".btr-error-log-list > li", (items) =>
			items.map((li) => (li.textContent ?? "").replace(/\s+/g, " ").trim()),
		)
		return summary === "No errors" ? [] : [summary, ...entries]
	} catch (err) {
		return [`could not read the error log: ${err instanceof Error ? err.message : String(err)}`]
	} finally {
		await Promise.all(ctx.pages.map((page) => page.close().catch(() => {})))
		await run.endTest(ctx)
		network.remove(ctx)
	}
}

/**
 * @param {BrowserName} browserName
 * @param {Test[]} tests
 * @param {Recordings} recordings
 */
const runBrowser = async (browserName, tests, recordings) => {
	const started = Date.now()
	const extensionDir = build(browserName)
	const network = new Network({ mode, recordings })
	// Chrome shows the add-on's requests to the harness. Firefox's come to this proxy instead.
	const proxy = browserName === "firefox" && mode === "replay" ? await startProxy(network) : null
	const launched =
		browserName === "chrome"
			? launchChrome({ mode, profile })
			: launchFirefox({ mode, proxy: proxy?.address })
	const { browser } = await launched.catch((err) => {
		proxy?.close()
		throw err
	})

	/** @type {Settings} */
	const settings = {
		mode,
		timeout,
		waitTimeout: Math.min(timeout, mode === "replay" ? 15000 : 30000),
		updateBaselines: flag("update-baselines"),
		trace: flag("trace"),
	}
	/** @type {Run} */
	const run =
		browserName === "chrome"
			? new ChromeRun(browser, network, settings)
			: new FirefoxRun(browser, network, proxy, settings)

	if (run.trace) {
		network.orphan.trace = []
	}

	/** @type {Result[]} */
	const results = []
	/** @type {string[]} */
	const runProblems = []

	const stop = () => browser.close().finally(() => process.exit(130))
	process.once("SIGINT", stop)

	try {
		await run.start(extensionDir)
		const version = await browser.version()
		console.log(`\n${browserName} (${version}), ${mode}, ${tests.length} test(s), ${jobs} at a time`)

		// Firefox's add-on storage can't be cleared from here, so tests that need it empty run first, alone.
		for (const test of tests.filter((candidate) => candidate.freshStorage)) {
			const result = await runTest(test, run, network, recordings)
			results.push(result)
			report(result)
		}

		const queue = tests.filter((test) => !test.freshStorage)
		const worker = async () => {
			for (let test = queue.shift(); test; test = queue.shift()) {
				const result = await runTest(test, run, network, recordings)
				results.push(result)
				report(result)
			}
		}

		await Promise.all(Array.from({ length: Math.min(jobs, tests.length) }, worker))

		// A busy machine makes pages run late. A test that then passes alone failed on timing, not on a bug.
		const failedTogether = results.filter(
			(result) =>
				result.problems.length && !tests.find((test) => test.name === result.name)?.freshStorage,
		)
		if (mode === "replay" && retry && jobs > 1 && failedTogether.length) {
			console.log(`  again, one at a time: ${failedTogether.map((result) => result.name).join(", ")}`)

			for (const first of failedTogether) {
				const test = tests.find((candidate) => candidate.name === first.name)
				if (!test) {
					continue
				}
				const again = await runTest(test, run, network, recordings)

				if (!again.problems.length) {
					again.alone = first.problems[0]?.split("\n")[0] ?? "failed"
				}

				results[results.indexOf(first)] = again
				report(again)
			}
		}

		const { orphan } = network
		saveTrace(browserName, "_background", orphan.trace)

		if (orphan.writes.length) {
			runProblems.push(listed("blocked writes from the background", orphan.writes))
		}

		if (orphan.missing.size && (verbose || mode === "replay")) {
			console.log(
				`\n  ${indent(listed("note: background requests not in any recording", orphan.missing))}`,
			)
		}

		if (run.browserName === "chrome") {
			const log = (await run.readLog()).filter((entry) => entry.at >= started && !entry.page)
			if (log.length) {
				runProblems.push(listed("extension error log (background)", log.map(logLine)))
			}
		} else if (tests.length) {
			const log = await firefoxLog(run, network)
			if (log.length) {
				runProblems.push(listed("extension error log", log))
			}
		}

		if (mode === "record") {
			recordings.saveShared()
		}
	} finally {
		process.removeListener("SIGINT", stop)
		await browser.close().catch(() => {})
		proxy?.close()
		fs.rmSync(extensionDir, { recursive: true, force: true })
		fs.rmSync(`${extensionDir}.maps`, { recursive: true, force: true })
	}

	for (const problem of runProblems) {
		console.log(`  FAIL  ${indent(problem)}`)
	}

	const failed = results.filter((result) => result.problems.length).length
	const alone = results.filter((result) => result.alone).length
	console.log(
		`${browserName}: ${results.length - failed} passed${alone ? ` (${alone} only alone)` : ""}, ${failed} failed${runProblems.length ? ", run problems above" : ""} in ${elapsed(started)}`,
	)

	return !failed && !runProblems.length
}

const main = async () => {
	const tests = loadTests()
	if (!tests.length) {
		console.error(`No tests match ${filters.join(", ")}.`)
		process.exit(1)
	}

	if (flag("list")) {
		console.log(tests.map((test) => test.name).join("\n"))
		return
	}

	if (!browsers.length) {
		console.error(`--browser takes chrome, firefox or both, not ${browserOption}.`)
		process.exit(1)
	}

	if (mode !== "replay" && !profile && browsers.includes("chrome")) {
		console.error(
			"Recording and live runs need a signed-in Chrome profile: set BTR_PROFILE or pass --profile=<dir>.",
		)
		process.exit(1)
	}

	if (mode === "record" && browsers.includes("firefox")) {
		console.error("Record with Chrome; Firefox replays the same recordings.")
		process.exit(1)
	}

	const recordings = new Recordings().load()

	if (mode === "replay") {
		const unrecorded = tests.filter((test) => !recordings.has(test.name)).map((test) => test.name)
		if (unrecorded.length) {
			console.error(
				`No recording for: ${unrecorded.join(", ")}.\nRecord first: npm run e2e:record -- ${unrecorded.join(" ")}`,
			)
			process.exit(1)
		}
	}

	let ok = true
	for (const browserName of browsers) {
		ok = (await runBrowser(browserName, tests, recordings)) && ok
	}

	if (mode === "record") {
		const removed = recordings.prune()
		console.log(
			`\nrecordings saved to ${path.relative(process.cwd(), RECORDINGS_DIR)}${removed ? `, ${removed} unused bodies removed` : ""}`,
		)
	}

	process.exitCode = ok ? 0 : 1
}

// lib/types.d.ts takes its run types from here, so only running this file starts a run.
if (require.main === module) {
	main().catch((err) => {
		console.error(err)
		process.exit(1)
	})
}

exports.ChromeRun = ChromeRun
exports.FirefoxRun = FirefoxRun
