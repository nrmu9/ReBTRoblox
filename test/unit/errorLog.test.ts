import { test } from "node:test"
import assert from "node:assert/strict"
import { cleanStack, errorKey, type ErrorEntry } from "@/platform/errorLog"
import { browserName, bugReportUrl, errorReport, groupErrors, stackFunction } from "@/platform/errorReport"

test("stacks lose the extension's id, which is unique to each install", () => {
	const stack = [
		"loadModel@moz-extension://e71a9dc8-84dc-4513-9b44-e291a3ae527e/js/chunk-ABC.js:3:57267",
		"at load (chrome-extension://dplimibgmlomamaljcclnjgcolbijcad/js/main.js:10:5)",
	].join("\n")
	const clean = cleanStack(stack)

	assert.ok(!clean.includes("e71a9dc8"))
	assert.ok(!clean.includes("dplimibgmlomamaljcclnjgcolbijcad"))
	assert.ok(clean.includes("ext/js/chunk-ABC.js:3:57267"))
	assert.ok(clean.includes("ext/js/main.js:10:5"))
})

test("very long stacks are cut short", () => {
	assert.ok(cleanStack("x".repeat(5000)).length <= 1501)
})

test("a report lists the newest first, with where, how often and the stack", () => {
	const log: ErrorEntry[] = [
		{
			at: Date.UTC(2026, 9, 23, 10),
			where: "content",
			page: "/home",
			message: "Error: old",
			count: 1,
			version: "4.5.0",
		},
		{
			at: Date.UTC(2026, 9, 23, 11),
			where: "background",
			message: "Error: new",
			stack: "ext/js/background.js:1:1",
			count: 3,
			version: "4.5.0",
		},
	]
	const report = errorReport(log)

	assert.ok(report.startsWith("ReBTRoblox "))
	assert.ok(report.indexOf("Error: new") < report.indexOf("Error: old"), "newest first")
	assert.ok(report.includes("[background] · ×3, 2026-10-23 11:00 · 4.5.0"))
	assert.ok(report.includes("[content] /home · 2026-10-23 10:00 · 4.5.0"))
	assert.ok(report.includes("ext/js/background.js:1:1"))
})

// From a real report: one failure across days and versions, its line numbers shifting.
const disconnected = (at: number, line: string, version: string, count = 2): ErrorEntry => ({
	at,
	where: "background",
	message: "Error: Attempt to postMessage on disconnected port",
	stack: `r@ext/js/background.js:1:3012\ngetServerAddress@ext/js/background.js:${line}`,
	count,
	version,
})

test("the same error on different days and versions is one entry", () => {
	const log = [
		disconnected(Date.UTC(2026, 9, 23, 16, 50), "3:55012", "4.6.0"),
		disconnected(Date.UTC(2026, 10, 17, 13, 2), "1:61692", "4.7.1"),
		disconnected(Date.UTC(2026, 10, 24, 7, 24), "1:61692", "4.7.3"),
		{
			...disconnected(Date.UTC(2026, 10, 10, 15, 35), "1:62380", "4.7.0", 1),
			stack: "r@ext/js/background.js:1:3012\nrequestBlogFeed/</<@ext/js/background.js:1:62380",
		},
	]
	const groups = groupErrors(log)

	assert.equal(groups.length, 2, "the blog feed one went through other code, so it stays apart")
	assert.equal(groups[0]?.count, 6)
	assert.equal(groups[0]?.first, Date.UTC(2026, 9, 23, 16, 50))
	assert.equal(groups[0]?.at, Date.UTC(2026, 10, 24, 7, 24))
	assert.deepEqual(groups[0]?.versions, ["4.6.0", "4.7.1", "4.7.3"])
	assert.ok(groups[0]?.stack?.includes("1:61692"), "the newest stack is kept")

	const report = errorReport(log)
	assert.equal(report.split("Attempt to postMessage").length - 1, 2)
	assert.ok(report.includes("×6, 2026-10-23 16:50 to 2026-11-24 07:24 · 4.6.0, 4.7.1, 4.7.3"))
})

test("errors differing in where or message stay apart", () => {
	const base = disconnected(1, "1:1", "4.7.4")
	assert.ok(errorKey(base) !== errorKey({ ...base, where: "content" }))
	assert.ok(errorKey(base) !== errorKey({ ...base, message: "Error: other" }))
	assert.equal(errorKey(base), errorKey({ ...base, stack: base.stack!.replace("1:1", "9:99") }))
})

test("a bug report names the browser and its major version", () => {
	assert.equal(
		browserName("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0"),
		"Firefox 150",
	)
	assert.equal(
		browserName(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36 Edg/147.0.0.0",
		),
		"Edge 147",
	)
	assert.equal(
		browserName(
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36",
		),
		"Chrome 147",
	)
	assert.equal(browserName("curl/8.0"), "")
})

test("the bug report link fills in the version and browser, and nothing from the log", () => {
	const url = new URL(bugReportUrl("4.5.0", "Gecko/20100101 Firefox/150.0"))

	assert.equal(url.origin + url.pathname, "https://github.com/nrmu9/ReBTRoblox/issues/new")
	assert.equal(url.searchParams.get("template"), "bug_report.yml")
	assert.equal(url.searchParams.get("version"), "4.5.0")
	assert.equal(url.searchParams.get("browser"), "Firefox 150")
	assert.deepEqual([...url.searchParams.keys()].toSorted(), ["browser", "template", "version"])
})

test("the function an error came from is named, skipping minified ones", () => {
	assert.equal(
		stackFunction("r@ext/js/background.js:1:3012\ngetServerAddress@ext/js/background.js:1:61692"),
		"getServerAddress",
	)
	assert.equal(
		stackFunction("r@ext/js/background.js:1:3012\nrequestBlogFeed/</<@ext/js/background.js:1:62380"),
		"requestBlogFeed",
	)
	assert.equal(
		stackFunction("Error: x\n    at Object.loadModel (chrome-extension://id/js/a.js:1:2)"),
		"loadModel",
	)
	assert.equal(stackFunction("e@ext/a.js:1:1\nt@ext/a.js:2:2"), null)
	assert.equal(stackFunction(undefined), null)
})
