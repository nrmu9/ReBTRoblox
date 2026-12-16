"use strict"

// Bundles the browser tests (hook, dom, xhr, idb) and serves them. With --run, opens each in headless browsers and
// waits for the page title to read ALL PASS.
// node test/serve.js [dom]                       serve one suite; open the printed URL
// node test/serve.js --run [--browser=both] [hook dom xhr idb]

const esbuild = require("esbuild")
const http = require("node:http")
const path = require("node:path")
const { defines } = require("../dev/defines")

const ROOT = path.join(__dirname, "..")
const PORT = 8790
const SUITES = { hook: "hook.test.ts", dom: "dom.test.ts", xhr: "xhr.test.ts", idb: "idb.test.ts" }
const TIMEOUT = 30000

const args = process.argv.slice(2)
const runMode = args.includes("--run")
const browserOption = args.find((arg) => arg.startsWith("--browser="))?.split("=")[1] ?? "chrome"
const browsers = browserOption === "both" ? ["chrome", "firefox"] : [browserOption]
const named = args.filter((arg) => !arg.startsWith("--"))
const suites = named.length ? named : runMode ? Object.keys(SUITES) : ["hook"]

const page = `<!doctype html><meta charset="utf-8"><title>running</title><body>`

const bundle = async (suite, target) => {
	if (!SUITES[suite]) {
		throw new Error(`unknown suite ${suite}; one of ${Object.keys(SUITES).join(", ")}`)
	}

	const built = await esbuild.build({
		entryPoints: [path.join(__dirname, SUITES[suite])],
		bundle: true,
		write: false,
		format: "iife",
		alias: { "@": path.join(ROOT, "src") },
		define: defines({ target }),
		logLevel: "error",
	})

	return built.outputFiles[0].text
}

const serve = (scripts, port) =>
	new Promise((resolve) => {
		const server = http.createServer((req, res) => {
			const [, target, suite, file] = req.url.split("/")
			const script = scripts[`${target}/${suite}`]

			if (!script) {
				res.writeHead(404)
				return res.end()
			}

			res.writeHead(200, {
				"content-type": file === "test.js" ? "text/javascript" : "text/html",
				"cache-control": "no-store",
			})
			res.end(file === "test.js" ? script : `${page}<script src="test.js"></script>`)
		})

		server.listen(port, "127.0.0.1", () => resolve(server))
	})

const launch = (browser) => {
	const { launchChrome, launchFirefox } = require("./e2e/lib/browsers")
	return (browser === "firefox" ? launchFirefox : launchChrome)({ mode: "local" })
}

const runSuites = async (base) => {
	let failed = 0

	for (const browser of browsers) {
		const { browser: instance } = await launch(browser)

		try {
			for (const suite of suites) {
				const tab = await instance.newPage()
				await tab.goto(`${base}/${browser}/${suite}/`, { waitUntil: "domcontentloaded" })

				const title = await tab
					.waitForFunction(() => document.title !== "running" && document.title, {
						timeout: TIMEOUT,
					})
					.then((handle) => handle.jsonValue())
					.catch(() => "TIMED OUT")
				const results = await tab.evaluate(
					() => document.getElementById("results")?.textContent ?? "",
				)
				const pass = title === "ALL PASS"

				console.log(`${pass ? "ok  " : "FAIL"} ${suite} in ${browser}: ${title}`)
				if (!pass) {
					failed++
					console.log(results.replace(/^/gm, "    "))
				}

				await tab.close()
			}
		} finally {
			await instance.close()
		}
	}

	return failed
}

const run = async () => {
	const targets = runMode ? browsers : ["firefox"]
	const scripts = {}

	for (const target of targets) {
		for (const suite of suites) {
			scripts[`${target}/${suite}`] = await bundle(suite, target)
		}
	}

	if (!runMode) {
		await serve(scripts, PORT)
		console.log(`tests on http://127.0.0.1:${PORT}/firefox/${suites[0]}/`)
		return
	}

	const server = await serve(scripts, 0)
	const base = `http://127.0.0.1:${server.address().port}`

	try {
		const failed = await runSuites(base)
		process.exitCode = failed ? 1 : 0
	} finally {
		server.close()
	}
}

run().catch((err) => {
	console.error(err)
	process.exit(1)
})
