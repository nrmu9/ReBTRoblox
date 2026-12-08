// @ts-check
"use strict"

// Firefox replay's network. WebDriver BiDi can't see the add-on's own requests and hides request bodies,
// so every request comes here instead and is answered by the same rules as Chrome's.

/**
 * @import { Socket } from "node:net"
 * @import { Decision, Header, Owner } from "./types"
 * @import { Network } from "./network"
 */

/**
 * @typedef {object} ProxyPort
 * @property {string} address host:port
 * @property {() => void} close
 */

/** @typedef {Awaited<ReturnType<typeof startProxy>>} ReplayProxy */

const { execFileSync } = require("node:child_process")
const fs = require("node:fs")
const http = require("node:http")
const os = require("node:os")
const path = require("node:path")
const tls = require("node:tls")

const findOpenssl = () => {
	if (process.env["BTR_OPENSSL"]) {
		return process.env["BTR_OPENSSL"]
	}

	const programs = process.env["PROGRAMFILES"] ?? "C:\\Program Files"
	const candidates =
		process.platform === "win32"
			? ["openssl", path.join(programs, "Git", "usr", "bin", "openssl.exe")]
			: ["openssl"]

	for (const candidate of candidates) {
		try {
			execFileSync(candidate, ["version"], { stdio: "ignore" })
			return candidate
		} catch {}
	}

	return null
}

/**
 * A throwaway self-signed certificate. Firefox runs with acceptInsecureCerts, so one serves every host.
 * Made per run rather than kept in git, as a committed private key gets flagged and reused.
 */
const makeCertificate = () => {
	const openssl = findOpenssl()
	if (!openssl) {
		throw new Error("Firefox replay needs openssl for its proxy's certificate. Set BTR_OPENSSL to one.")
	}

	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "btr-e2e-cert-"))

	try {
		const config = path.join(dir, "req.cnf")
		// A config file rather than -subj, which Git's MSYS openssl would read as a path.
		fs.writeFileSync(config, "[req]\nprompt = no\ndistinguished_name = dn\n[dn]\nCN = btr-e2e-replay\n")
		execFileSync(
			openssl,
			[
				"req",
				"-x509",
				"-newkey",
				"ec",
				"-pkeyopt",
				"ec_paramgen_curve:prime256v1",
				"-nodes",
				"-days",
				"2",
				"-config",
				config,
				"-keyout",
				path.join(dir, "key.pem"),
				"-out",
				path.join(dir, "cert.pem"),
			],
			{ stdio: "ignore" },
		)

		return {
			key: fs.readFileSync(path.join(dir, "key.pem")),
			cert: fs.readFileSync(path.join(dir, "cert.pem")),
		}
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
}

/**
 * The full address of a proxied request: absolute for plain HTTP, host-relative inside a CONNECT tunnel.
 * @param {string} url
 * @param {string | undefined} host
 * @param {boolean} secure
 */
const targetOf = (url, host, secure) => {
	if (/^https?:\/\//i.test(url)) {
		return url
	}

	return `${secure ? "https" : "http"}://${host}${url.startsWith("/") ? url : `/${url}`}`
}

/** @param {string[]} raw Names and values in turn, as Node's rawHeaders. */
const lowerHeaders = (raw) => {
	/** @type {Record<string, string>} */
	const headers = {}
	for (let i = 0; i + 1 < raw.length; i += 2) {
		const name = String(raw[i]).toLowerCase()
		const value = String(raw[i + 1])
		headers[name] = name in headers ? `${headers[name]}, ${value}` : value
	}
	return headers
}

/**
 * What to write back for a decision, or null to drop the connection: blocks and anything that would
 * reach the network fail in the browser rather than get an answer. Firefox retries a dropped request a
 * few times before it gives up, so a trace lists those more than once.
 * @param {Partial<Decision>} decision
 * @param {string | undefined} method
 */
const toReply = (decision, method) => {
	if (!decision.respond) {
		return null
	}

	const { status, headers, body } = decision.respond
	const kept = headers.filter(
		([name]) => !["content-length", "transfer-encoding", "content-encoding", "connection"].includes(name),
	)
	const data = method === "HEAD" ? Buffer.alloc(0) : body

	/** @type {Header[]} */
	const headersOut = [...kept, ["content-length", String(data.length)]]
	return { status, headers: headersOut, body: data }
}

/**
 * @param {http.IncomingMessage} req
 * @returns {Promise<Buffer | null>}
 */
const readBody = (req) =>
	new Promise((resolve, reject) => {
		/** @type {Buffer[]} */
		const chunks = []
		req.on("data", (chunk) => chunks.push(chunk))
		req.on("end", () => resolve(chunks.length ? Buffer.concat(chunks) : null))
		req.on("error", reject)
	})

/** @param {number | undefined} ms */
const sleep = (ms) => (ms ? new Promise((resolve) => setTimeout(resolve, ms)) : null)

/**
 * The host of a CONNECT's "host:port", without an IPv6 address's brackets.
 * @param {string | undefined} target
 */
const tunnelHost = (target = "") => {
	const match = /^\[([^\]]+)\](?::\d+)?$/.exec(target) ?? /^([^:[\]]+)(?::\d+)?$/.exec(target)
	return match?.[1]?.toLowerCase() ?? null
}

/**
 * Starts the proxy on a spare loopback port. `network` decides each request as it does BiDi's, and its
 * tunnels(host) says which hosts get a tunnel. Requests to the main port have no owner, like the
 * background's in Chrome. listen(owner) opens another port whose requests are that owner's.
 * @param {Pick<Network, "decide" | "tunnels">} network
 * @param {{ certificate?: { key?: Buffer, cert?: Buffer } }} [options]
 */
const startProxy = async (network, { certificate = makeCertificate() } = {}) => {
	/** @type {WeakMap<Socket, Owner | null>} */
	const owners = new WeakMap()
	/** @type {Set<Socket>} */
	const sockets = new Set()

	/**
	 * @param {http.IncomingMessage} req
	 * @param {http.ServerResponse} res
	 * @param {boolean} secure
	 */
	const answer = async (req, res, secure) => {
		const headers = lowerHeaders(req.rawHeaders)
		const url = targetOf(req.url ?? "/", headers["host"], secure)
		const body = await readBody(req)
		const method = req.method ?? "GET"
		const decision = network.decide(owners.get(req.socket) ?? null, method, url, headers, body)
		await sleep(decision.delay)

		const reply = toReply(decision, method)
		if (!reply) {
			req.socket.destroy()
			return
		}

		res.writeHead(reply.status, reply.headers.flat())
		res.end(reply.body)
	}

	// A request that can't be read or answered fails like a blocked one.
	/**
	 * @param {boolean} secure
	 * @returns {http.RequestListener}
	 */
	const handle = (secure) => (req, res) => answer(req, res, secure).catch(() => req.socket.destroy())

	/**
	 * @param {Socket} socket
	 * @param {Owner | null} owner
	 */
	const track = (socket, owner) => {
		owners.set(socket, owner)
		sockets.add(socket)
		socket.on("close", () => sockets.delete(socket))
		socket.on("error", () => socket.destroy())
	}

	// The tunnels' requests, once their TLS is taken off. It never listens itself.
	const inner = http.createServer({ keepAliveTimeout: 30e3 }, handle(true))

	/**
	 * @param {Owner | null} owner
	 * @returns {Promise<ProxyPort>}
	 */
	const listen = async (owner) => {
		const outer = http.createServer({ keepAliveTimeout: 30e3 }, handle(false))
		outer.on("connection", (socket) => track(socket, owner))

		outer.on("connect", (req, socket, head) => {
			// Firefox's own traffic, such as its settings updates, fails at once as it did with no proxy.
			if (!network.tunnels(tunnelHost(req.url))) {
				socket.end("HTTP/1.1 502 Bad Gateway\r\ncontent-length: 0\r\n\r\n")
				return
			}

			socket.write("HTTP/1.1 200 Connection Established\r\n\r\n")
			if (head?.length) {
				socket.unshift(head)
			}

			const secured = new tls.TLSSocket(socket, { isServer: true, ...certificate })
			track(secured, owner)
			inner.emit("connection", secured)
		})

		await new Promise((resolve, reject) => {
			outer.once("error", reject)
			outer.listen(0, "127.0.0.1", () => resolve(undefined))
		})

		const close = () => {
			for (const socket of sockets) {
				if (owners.get(socket) === owner) {
					socket.destroy()
				}
			}
			outer.close()
		}

		const bound = outer.address()
		if (!bound || typeof bound === "string") {
			throw new Error(`the proxy listens on ${bound}, not a port`)
		}

		return { address: `127.0.0.1:${bound.port}`, close }
	}

	const main = await listen(null)

	return {
		address: main.address,
		listen,
		close: () => {
			main.close()
			for (const socket of sockets) {
				socket.destroy()
			}
			inner.close()
		},
	}
}

module.exports = { startProxy, makeCertificate, findOpenssl, targetOf, tunnelHost, toReply, lowerHeaders }
