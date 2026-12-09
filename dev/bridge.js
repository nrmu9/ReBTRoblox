"use strict"

// Local eval bridge for the ReBTRoblox DEV build. No dependencies.

const crypto = require("node:crypto")
const fs = require("node:fs")
const http = require("node:http")
const path = require("node:path")

const HOST = "127.0.0.1"
const PORT = Number(process.env.BTR_BRIDGE_PORT) || 8787
// Any other Host is a rebound DNS name pointing a website at us.
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`])
const EXTENSION_ORIGIN = /^(moz|chrome)-extension:\/\/[\w-]+$/
// Read it with: curl -H "x-btr-token: $(cat .bridge-token)" ...
const TOKEN_FILE = path.join(__dirname, "..", PORT === 8787 ? ".bridge-token" : `.bridge-token-${PORT}`)
const TOKEN = process.env.BTR_BRIDGE_TOKEN || crypto.randomBytes(16).toString("hex")
// Ours, not the extension's: running code and reading its logs need the token.
const TOKEN_ROUTES = new Set(["POST /eval", "GET /logs"])

const JOB_TIMEOUT = 30000
const POLL_TIMEOUT = 25000
const LOG_LIMIT = 1000

const jobs = []
const waiters = []
const pending = new Map()
const logs = []

let nextId = 1
let lastSeen = 0

const connected = () => lastSeen !== 0 && Date.now() - lastSeen < POLL_TIMEOUT + 10000

const reply = (res, code, data) => {
	const body = JSON.stringify(data)

	res.writeHead(code, {
		"content-type": "application/json",
		"content-length": Buffer.byteLength(body),
		"cache-control": "no-store",
	})

	res.end(body)
}

const readBody = (req) =>
	new Promise((resolve) => {
		let body = ""

		req.setEncoding("utf8")
		req.on("data", (chunk) => {
			body += chunk
		})
		req.on("end", () => resolve(body))
		req.on("error", () => resolve(""))
	})

const drop = (waiter) => {
	const index = waiters.indexOf(waiter)

	if (index !== -1) {
		waiters.splice(index, 1)
		clearTimeout(waiter.timer)
	}
}

const dispatch = () => {
	while (jobs.length && waiters.length) {
		const waiter = waiters.shift()
		clearTimeout(waiter.timer)
		reply(waiter.res, 200, jobs.shift())
	}
}

const routes = {
	"GET /poll"(req, res) {
		lastSeen = Date.now()

		if (jobs.length) {
			return reply(res, 200, jobs.shift())
		}

		const waiter = { res }

		waiter.timer = setTimeout(() => {
			drop(waiter)
			reply(res, 200, { idle: true })
		}, POLL_TIMEOUT)

		res.on("close", () => drop(waiter))
		waiters.push(waiter)
	},

	"POST /eval"(req, res, url, body) {
		const id = nextId++

		const timer = setTimeout(() => {
			pending.delete(id)

			const index = jobs.findIndex((job) => job.id === id)
			if (index !== -1) {
				jobs.splice(index, 1)
			}

			reply(res, 504, { ok: false, error: connected() ? "timed out" : "extension not connected" })
		}, JOB_TIMEOUT)

		pending.set(id, { res, timer })
		jobs.push({ id, target: url.searchParams.get("target") || "tab", code: body })
		dispatch()
	},

	"POST /result"(req, res, url, body) {
		lastSeen = Date.now()

		let msg

		try {
			msg = JSON.parse(body)
		} catch (err) {
			return reply(res, 400, { error: "bad json" })
		}

		const entry = pending.get(msg.id)

		if (entry) {
			pending.delete(msg.id)
			clearTimeout(entry.timer)
			reply(entry.res, 200, msg)
		}

		reply(res, 200, { ok: true })
	},

	"POST /log"(req, res, url, body) {
		lastSeen = Date.now()

		try {
			const entry = JSON.parse(body)
			entry.at = new Date().toTimeString().slice(0, 8)

			logs.push(entry)
			while (logs.length > LOG_LIMIT) {
				logs.shift()
			}
		} catch (err) {
			/* ignore malformed */
		}

		reply(res, 200, { ok: true })
	},

	"GET /logs"(req, res, url) {
		const level = url.searchParams.get("level")
		const match = url.searchParams.get("match")
		const count = Number(url.searchParams.get("n")) || 50

		let out = logs

		if (level) {
			out = out.filter((entry) => entry.level === level)
		}
		if (match) {
			out = out.filter((entry) => JSON.stringify(entry).includes(match))
		}

		out = out.slice(-count)

		if (url.searchParams.get("clear")) {
			logs.length = 0
		}

		reply(res, 200, out)
	},

	"GET /status"(req, res) {
		reply(res, 200, { connected: connected(), queued: jobs.length, logs: logs.length })
	},
}

const sameToken = (given) =>
	typeof given === "string" &&
	given.length === TOKEN.length &&
	crypto.timingSafeEqual(Buffer.from(given), Buffer.from(TOKEN))

/** Why a request is refused, or null. Curl sends no Origin and the extension sends its own. */
const refusal = (req, key, url) => {
	if (!HOSTS.has(req.headers.host ?? "")) {
		return "bad host"
	}

	const origin = req.headers.origin

	if (origin !== undefined && !EXTENSION_ORIGIN.test(origin)) {
		return "bad origin"
	}

	// An <img> or <script> GET from a page carries no Origin, but does say it isn't a fetch.
	const mode = req.headers["sec-fetch-mode"]

	if (origin === undefined && mode !== undefined && mode !== "cors") {
		return "bad fetch mode"
	}

	if (TOKEN_ROUTES.has(key) && !sameToken(req.headers["x-btr-token"] ?? url.searchParams.get("token"))) {
		return "missing or wrong x-btr-token (see .bridge-token)"
	}

	return null
}

const server = http.createServer(async (req, res) => {
	const url = new URL(req.url, `http://${HOST}:${PORT}`)
	const key = `${req.method} ${url.pathname}`
	const refused = refusal(req, key, url)

	if (refused) {
		req.resume()
		return reply(res, 403, { error: refused })
	}

	const route = routes[key]

	if (!route) {
		return reply(res, 404, { error: "unknown route", routes: Object.keys(routes) })
	}

	const body = req.method === "POST" ? await readBody(req) : ""

	try {
		route(req, res, url, body)
	} catch (err) {
		console.error(err)
		if (!res.headersSent) {
			reply(res, 500, { error: "internal error, see the bridge console" })
		}
	}
})

server.listen(PORT, HOST, () => {
	fs.writeFileSync(TOKEN_FILE, TOKEN + "\n", { mode: 0o600 })
	console.log(`btr bridge on http://${HOST}:${PORT}, token in ${path.basename(TOKEN_FILE)}: ${TOKEN}`)
})
