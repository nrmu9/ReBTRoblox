"use strict"

const { fork } = require("node:child_process")
const path = require("node:path")

const args = process.argv.slice(2)
const PORT = Number(process.env.BTR_BRIDGE_PORT) || 8787

/** Whether something already answers on the bridge's port: a second dev run would wipe dist/ under it. */
const portTaken = () =>
	fetch(`http://127.0.0.1:${PORT}/status`, { signal: AbortSignal.timeout(1500) }).then(
		() => true,
		(err) => err?.cause?.code !== "ECONNREFUSED",
	)

const start = () => {
	const children = [
		fork(path.join(__dirname, "build.js"), ["--dev", "--watch", ...args], { stdio: "inherit" }),
		fork(path.join(__dirname, "bridge.js"), [], { stdio: "inherit" }),
	]

	const shutdown = () => {
		for (const child of children) {
			child.kill()
		}
		process.exit(0)
	}

	process.on("SIGINT", shutdown)
	process.on("SIGTERM", shutdown)

	for (const child of children) {
		child.on("exit", (code) => {
			if (code) {
				shutdown()
			}
		})
	}
}

const main = async () => {
	if (await portTaken()) {
		console.error(
			`Something already answers on port ${PORT}: is npm run dev running elsewhere? Not starting.`,
		)
		process.exit(1)
	}

	start()
}

main().catch((err) => {
	console.error(err)
	process.exit(1)
})
