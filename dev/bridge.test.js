"use strict"

// Starts dev/bridge.js on a spare port and checks that only curl and the extension get in.

const { fork } = require("node:child_process")
const fs = require("node:fs")
const http = require("node:http")
const path = require("node:path")

const PORT = 18787 + (process.pid % 1000)
const TOKEN = "test-token-0123456789abcdef"
const TOKEN_FILE = path.join(__dirname, "..", `.bridge-token-${PORT}`)

const request = (method, url, headers = {}, body = "") =>
	new Promise((resolve, reject) => {
		const req = http.request(
			{
				host: "127.0.0.1",
				port: PORT,
				method,
				path: url,
				headers: { host: `127.0.0.1:${PORT}`, ...headers },
			},
			(res) => {
				let text = ""
				res.on("data", (chunk) => (text += chunk))
				res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }))
			},
		)
		req.on("error", reject)
		req.end(body)
	})

const main = async () => {
	const child = fork(path.join(__dirname, "bridge.js"), [], {
		env: { ...process.env, BTR_BRIDGE_PORT: String(PORT), BTR_BRIDGE_TOKEN: TOKEN },
		stdio: "pipe",
	})

	await new Promise((resolve, reject) => {
		child.stdout.on("data", (chunk) => String(chunk).includes("btr bridge on") && resolve())
		child.on("exit", (code) => reject(new Error(`bridge exited with ${code}`)))
	})

	let failed = 0
	const check = (label, ok, detail = "") => {
		console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? ` :: ${detail}` : ""}`)
		if (!ok) failed++
	}

	try {
		const status = await request("GET", "/status")
		check("curl reads the status", status.status === 200, status.text)
		check("no wildcard cors", status.headers["access-control-allow-origin"] === undefined)

		check("token file written", fs.readFileSync(TOKEN_FILE, "utf8").trim() === TOKEN)

		const site = await request("POST", "/eval?target=bg", { origin: "https://evil.example" }, "1")
		check("a website can't eval", site.status === 403, site.text)

		const nul = await request("POST", "/eval?target=bg", { origin: "null", "x-btr-token": TOKEN }, "1")
		check("an opaque origin can't eval, even with the token", nul.status === 403, nul.text)

		const rebound = await request("GET", "/status", { host: `evil.example:${PORT}` })
		check("a rebound host is refused", rebound.status === 403, rebound.text)

		const image = await request("GET", "/poll", { "sec-fetch-mode": "no-cors" })
		check("a page's <img> can't take a job", image.status === 403, image.text)

		const noToken = await request("POST", "/eval?target=bg", {}, "1")
		check("eval needs the token", noToken.status === 403, noToken.text)

		const wrong = await request("POST", "/eval?target=bg", { "x-btr-token": "nope" }, "1")
		check("a wrong token is refused", wrong.status === 403, wrong.text)

		const logs = await request("GET", "/logs")
		check("logs need the token", logs.status === 403, logs.text)

		const logsOk = await request("GET", `/logs?token=${TOKEN}`)
		check("logs open with the token in the query", logsOk.status === 200, logsOk.text)

		const extension = await request(
			"POST",
			"/log",
			{ origin: "moz-extension://0123abcd-4567-89ef-0123-456789abcdef", "sec-fetch-mode": "cors" },
			JSON.stringify({ level: "log", args: ["hi"] }),
		)
		check("the extension can post logs", extension.status === 200, extension.text)

		// The job waits for an extension that never polls; its request is dropped once queued.
		const queued = await new Promise((resolve) => {
			const req = http.request({
				host: "127.0.0.1",
				port: PORT,
				method: "POST",
				path: "/eval?target=bg",
				headers: { host: `localhost:${PORT}`, "x-btr-token": TOKEN },
			})
			req.on("error", () => {})
			req.end("1 + 1")
			setTimeout(async () => {
				resolve(await request("GET", "/status"))
				req.destroy()
			}, 300)
		})
		check("curl with the token queues a job", JSON.parse(queued.text).queued === 1, queued.text)

		const poll = await request("GET", "/poll", {
			origin: "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
		})
		check("the extension takes the job", JSON.parse(poll.text).code === "1 + 1", poll.text)
	} finally {
		child.kill()
		fs.rmSync(TOKEN_FILE, { force: true })
	}

	console.log(failed ? `\n${failed} failing` : "\nall passing")
	process.exit(failed ? 1 : 0)
}

main().catch((err) => {
	console.error(err)
	process.exit(1)
})
