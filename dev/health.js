"use strict"

// Lists hooks that never match on any page. Runs a Chrome dev build in headless Chrome, signed out in a
// throwaway profile or signed in with --profile=<a test account's Chrome profile>. --public checks the
// signed-out pages against dev/health-public.json.

const { spawnSync } = require("node:child_process")
const fs = require("node:fs")
const path = require("node:path")
const { launchChrome } = require("../test/e2e/lib/browsers")

const ROOT = path.join(__dirname, "..")
const PAGES = require("../src/runtime/pages.json")

// A page of each kind in src/runtime/pages.json. null where only some accounts have one.
const SAMPLES = {
	avatar: "https://www.roblox.com/my/avatar",
	catalog: "https://www.roblox.com/catalog",
	gamedetails: "https://www.roblox.com/games/920587237/Adopt-Me",
	privategame: null,
	games: "https://www.roblox.com/discover",
	// Roblox's own groups get new layouts first, so an ordinary one is checked.
	groups: "https://www.roblox.com/communities/295182",
	groupadmin: null,
	home: "https://www.roblox.com/home",
	inventory: "https://www.roblox.com/users/inventory",
	favorites: "https://www.roblox.com/users/favorites",
	itemdetails: "https://www.roblox.com/catalog/1365767",
	messages: "https://www.roblox.com/my/messages",
	money: "https://www.roblox.com/transactions",
	friends: "https://www.roblox.com/users/friends",
	profile: "https://www.roblox.com/users/1/profile",
	create_dashboard: "https://create.roblox.com/dashboard/creations",
	create_store: "https://create.roblox.com/store/models",
	hiddenitem: null,
	bannedprofile: null,
	account: "https://www.roblox.com/my/account",
}

// Hooks that only match after a click or on some accounts, by part of their key.
const EXPECTED = [
	["#buy-robux-popover", "after opening the robux menu"],
	['/inventory"])', "while a profile's menu is open"],
	[".foundation-web-menu:has(", "while the account menu is open"],
	["#configure-item", "on items you own"],
	["VisitButtonEditGLI", "on games you can edit"],
	[".btr-wrapper-Store", "on profiles with a store"],
	[".btr-wrapper-Collections", "on profiles with collections"],
	["gameUrl", "for a friend who is in a game"],
	[".MuiMenu-list > li", "while a community's menu is open"],
	["profile header sent by the page", "with exact counts on, on a profile"],
]

const expectedReason = (key) => EXPECTED.find(([part]) => key.includes(part))?.[1]

const PUBLIC = ["catalog", "gamedetails", "games", "groups", "itemdetails", "profile", "create_store"]
const BASELINE_FILE = path.join(__dirname, "health-public.json")

const args = process.argv.slice(2)
const option = (name) =>
	args
		.find((arg) => arg.startsWith(`--${name}=`))
		?.split("=")
		.slice(1)
		.join("=")
const verbose = args.includes("--verbose")
const wait = Number(option("wait")) || 20
const tabs = Number(option("tabs")) || 3
const profile = option("profile")
const pages = args.filter((arg) => !arg.startsWith("--"))
const publicOnly = args.includes("--public")
const updateBaseline = args.includes("--update-baseline")

// A page counts as loaded once its counts hold still this long.
const SETTLE = 3000
const POLL = 750

/** The minifier picks a new parameter name from build to build. */
const stableKey = (key) => {
	const name = /: constructor ([\w$]+)=>/.exec(key)?.[1]
	return name ? key.replace(/[\w$]+/g, (word) => (word === name ? "props" : word)) : key
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const buildDev = () => {
	const out = path.join("artifacts", `health-${process.pid}`)
	const result = spawnSync(
		process.execPath,
		[path.join(__dirname, "build.js"), "--dev", "--target=chrome", `--out=${out}`],
		{ cwd: ROOT, encoding: "utf8" },
	)

	if (result.status !== 0) {
		throw new Error(`the dev build failed:\n${result.stdout}${result.stderr}`)
	}

	return path.join(ROOT, out)
}

/** The content script's counts, read in its own isolated world through the devtools protocol. */
const contentCounts = async (page, extensionId) => {
	const session = await page.createCDPSession()
	const contexts = []
	session.on("Runtime.executionContextCreated", ({ context }) => contexts.push(context))

	try {
		await session.send("Runtime.enable")
		const frameId = page.mainFrame()._id
		const ours = contexts.find(
			(context) =>
				context.origin === `chrome-extension://${extensionId}` &&
				context.auxData?.frameId === frameId,
		)

		if (!ours) {
			return null
		}

		const { result } = await session.send("Runtime.evaluate", {
			expression: "JSON.stringify(globalThis.__btrHealth ?? null)",
			contextId: ours.id,
			returnByValue: true,
		})

		return JSON.parse(result.value ?? "null")
	} finally {
		await session.detach().catch(() => {})
	}
}

const check = async (browser, extensionId, url) => {
	const page = await browser.newPage()
	const started = Date.now()
	let last = null
	let stableSince = 0
	let report = null

	try {
		await page.goto(url, { waitUntil: "domcontentloaded", timeout: wait * 1000 }).catch(() => {})

		while (Date.now() - started < wait * 1000) {
			await sleep(POLL)

			const main = await page
				.evaluate(() => ({
					url: location.href,
					page: globalThis.__btrHealth ?? null,
					errors: globalThis.__btrInjectErrors ?? [],
				}))
				.catch(() => null)

			if (!main) {
				continue
			}

			report = { ...main, content: await contentCounts(page, extensionId).catch(() => null) }
			const counts = JSON.stringify([report.content, report.page])

			if (counts !== last) {
				last = counts
				stableSince = Date.now()
			} else if (Date.now() - stableSince >= SETTLE) {
				break
			}
		}
	} finally {
		await page.close().catch(() => {})
	}

	if (!report) {
		throw new Error("the page did not finish loading")
	}

	if (!report.content && !report.page) {
		throw new Error("no counts on the page")
	}

	return { ...report, seconds: Math.round((Date.now() - started) / 100) / 10 }
}

const pageList = () => {
	if (pages.length) {
		return pages
	}

	if (publicOnly) {
		return PUBLIC.map((name) => SAMPLES[name])
	}

	const unknown = Object.keys(PAGES).filter((name) => !(name in SAMPLES))

	if (unknown.length) {
		throw new Error(
			`src/runtime/pages.json has ${unknown.join(", ")}: add a sample to SAMPLES in dev/health.js`,
		)
	}

	const none = Object.keys(SAMPLES).filter((name) => !SAMPLES[name])
	console.log(`not covered (no sample page): ${none.join(", ")}\n`)

	return Object.values(SAMPLES).filter(Boolean)
}

const main = async () => {
	const list = pageList()
	const extension = buildDev()
	const { browser } = await launchChrome({ mode: profile ? "live" : "health", profile })

	const seen = new Map()
	const failed = []
	const errors = new Set()
	const started = Date.now()

	try {
		const { id: extensionId } = await browser.installExtension(extension)

		const worker = async (queue) => {
			for (let url = queue.shift(); url; url = queue.shift()) {
				try {
					const report = await check(browser, extensionId, url)
					const where = new URL(report.url).pathname

					for (const counts of [report.content, report.page]) {
						for (const [name, hits] of Object.entries(counts || {})) {
							const key = stableKey(name)
							const entry = seen.get(key) ?? { registered: new Set(), matched: new Set() }
							entry.registered.add(where)

							if (hits > 0) {
								entry.matched.add(where)
							}

							seen.set(key, entry)
						}
					}

					for (const error of report.errors) {
						errors.add(error.split("\n")[0])
					}

					const sizes = [report.content, report.page].map(
						(counts) => Object.keys(counts ?? {}).length,
					)
					console.log(
						`${url} -> ${where} (${report.seconds}s, ${sizes[0]} content and ${sizes[1]} page hooks)`,
					)
				} catch (err) {
					console.log(`${url} failed`)
					failed.push(`${url}: ${err.message}`)
				}
			}
		}

		const checkAll = () => {
			const queue = [...list]
			return Promise.all(Array.from({ length: Math.min(tabs, list.length) }, () => worker(queue)))
		}

		await checkAll()

		// A slow page can miss a hook once, so only what is missing twice counts.
		if (publicOnly && !updateBaseline && (failed.length || lostHooks(seen).length)) {
			console.log("\nChecking again:\n")
			failed.length = 0
			await checkAll()
		}
	} finally {
		await browser.close()
		fs.rmSync(extension, { recursive: true, force: true })
	}

	if (publicOnly) {
		return reportPublic(seen, errors, failed)
	}

	const never = [...seen].filter(([, entry]) => entry.matched.size === 0)
	never.sort(([a], [b]) => a.localeCompare(b))

	const missing = never.filter(([key]) => !expectedReason(key))
	const idle = never.filter(([key]) => expectedReason(key))

	console.log(
		`\n${list.length} pages in ${Math.round((Date.now() - started) / 1000)}s${profile ? "" : ", signed out"}. ` +
			`${seen.size} hooks seen, ${missing.length} never matched on any page:\n`,
	)

	for (const [key, entry] of missing) {
		console.log(`  ${key}`)
		console.log(`      registered on ${entry.registered.size} page(s)`)
	}

	if (idle.length) {
		console.log("\nAlso unmatched, but they only match:\n")

		for (const [key] of idle) {
			console.log(`  ${key}\n      ${expectedReason(key)}`)
		}
	}

	if (verbose) {
		console.log("\nMatched somewhere, missed on a page it registered on:\n")

		for (const [key, entry] of seen) {
			const missed = [...entry.registered].filter((where) => !entry.matched.has(where))

			if (entry.matched.size && missed.length) {
				console.log(`  ${key}\n      missed on ${missed.join(", ")}`)
			}
		}
	}

	if (errors.size) {
		console.log("\nInjected functions that threw:\n")

		for (const error of errors) {
			console.log(`  ${error}`)
		}
	}

	if (failed.length) {
		console.log("\nPages that could not be checked:\n")

		for (const line of failed) {
			console.log(`  ${line}`)
		}
	}

	process.exitCode = missing.length || failed.length ? 1 : 0
}

const lostHooks = (seen) =>
	JSON.parse(fs.readFileSync(BASELINE_FILE, "utf8")).filter((key) => !seen.get(key)?.matched.size)

/** Signed out, only hooks that matched when the baseline was taken are expected to match. */
const reportPublic = (seen, errors, failed) => {
	const matched = [...seen].filter(([, entry]) => entry.matched.size).map(([key]) => key)
	matched.sort()

	if (updateBaseline) {
		fs.writeFileSync(BASELINE_FILE, `${JSON.stringify(matched, null, "\t")}\n`)
		console.log(`\n${matched.length} matched hooks written to ${path.relative(ROOT, BASELINE_FILE)}`)
		return
	}

	const baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, "utf8"))
	const lost = lostHooks(seen)
	const gained = matched.filter((key) => !baseline.includes(key))

	const section = (title, lines) => {
		if (lines.length) {
			console.log(`\n${title}:\n`)
			for (const line of lines) {
				console.log(`  ${line}`)
			}
		}
	}

	console.log(`\n${matched.length} hooks matched signed out, ${baseline.length} in the baseline.`)
	section("Matched in the baseline, no longer match", lost)
	section("Injected functions that threw", [...errors])
	section("Pages that could not be checked", failed)
	section("New matches (node dev/health.js --public --update-baseline adds them)", gained)

	process.exitCode = lost.length || errors.size || failed.length ? 1 : 0
}

main().catch((err) => {
	console.error(err)
	process.exit(1)
})
