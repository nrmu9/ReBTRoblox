"use strict"

const esbuild = require("esbuild")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")

const ROOT = path.join(__dirname, "..")
const TESTS = path.join(ROOT, "test", "unit")

const run = async () => {
	const files = fs.readdirSync(TESTS).filter((file) => file.endsWith(".test.ts"))
	const out = fs.mkdtempSync(path.join(os.tmpdir(), "rebtroblox-unit-"))

	try {
		await esbuild.build({
			entryPoints: files.map((file) => path.join(TESTS, file)),
			outdir: out,
			bundle: true,
			platform: "node",
			format: "cjs",
			target: "node20",
			alias: { "@": path.join(ROOT, "src") },
			inject: [path.join(TESTS, "setup.js")],
			define: {
				__BACKGROUND__: "true",
				__DEV__: "false",
				__MV3__: "false",
				__PASSKEY_PROXY__: "false",
			},
			logLevel: "error",
		})

		const result = spawnSync(
			process.execPath,
			["--test", ...files.map((file) => path.join(out, file.replace(/\.ts$/, ".js")))],
			{ stdio: "inherit" },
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
