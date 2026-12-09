"use strict"

// Bundles the unit tests with shared chunks once per browser build (Firefox MV2 and Chrome MV3) and runs them.

const esbuild = require("esbuild")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { defines } = require("./defines")

const ROOT = path.join(__dirname, "..")
const TESTS = path.join(ROOT, "test", "unit")
const NODE_MAJOR = fs.readFileSync(path.join(ROOT, ".node-version"), "utf8").trim().split(".")[0]
// A few files at a time: a process per core starved the timers of the ones still running.
const CONCURRENCY = Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2)))
const TARGETS = ["firefox", "chrome"]

const args = process.argv.slice(2)
const only = args.find((arg) => arg.startsWith("--target="))?.split("=")[1]
const filters = args.filter((arg) => !arg.startsWith("--"))

const bundle = (files, target, out) =>
	esbuild.build({
		entryPoints: files.map((file) => path.join(TESTS, file)),
		outdir: path.join(out, target),
		bundle: true,
		splitting: true,
		platform: "node",
		format: "esm",
		outExtension: { ".js": ".mjs" },
		target: `node${NODE_MAJOR}`,
		alias: { "@": path.join(ROOT, "src") },
		// The background's view: unit tests reach code that branches on it.
		define: defines({ target, background: true }),
		logLevel: "error",
	})

const run = async () => {
	const files = fs
		.readdirSync(TESTS)
		.filter((file) => file.endsWith(".test.ts"))
		.filter((file) => !filters.length || filters.some((part) => file.includes(part)))

	// With no files, node --test looks through the whole repo and finds the e2e tooling tests.
	if (!files.length) {
		console.error(`no unit test file matches ${filters.join(", ")}`)
		process.exitCode = 1
		return
	}

	const targets = only ? [only] : TARGETS
	const out = fs.mkdtempSync(path.join(os.tmpdir(), "rebtroblox-unit-"))

	try {
		await Promise.all(targets.map((target) => bundle(files, target, out)))

		const result = spawnSync(
			process.execPath,
			[
				"--test",
				// Preloaded, as bundled into each file it could run after the shared code that reads its globals.
				"--require",
				path.join(TESTS, "setup.js"),
				`--test-concurrency=${CONCURRENCY}`,
				...targets.flatMap((target) =>
					files.map((file) => path.join(out, target, file.replace(/\.ts$/, ".mjs"))),
				),
			],
			{ stdio: "inherit", cwd: ROOT },
		)

		process.exitCode = result.status ?? 1
	} finally {
		fs.rmSync(out, { recursive: true, force: true })
	}
}

run().catch((err) => {
	console.error(err)
	process.exit(1)
})
