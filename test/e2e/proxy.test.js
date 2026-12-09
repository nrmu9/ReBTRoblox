// @ts-check
"use strict"

/** @import { Owner, RecordedEntry } from "./lib/types" */

// Checks Firefox replay's proxy: how it reads requests, and that it answers them by the harness's rules.

const assert = require("node:assert/strict")
const http = require("node:http")
const tls = require("node:tls")
const { Network } = require("./lib/network")
const {
	findOpenssl,
	lowerHeaders,
	makeCertificate,
	startProxy,
	targetOf,
	toReply,
	tunnelHost,
} = require("./lib/proxy")
const { Recordings } = require("./lib/recordings")

assert.equal(targetOf("http://a.roblox.com/x?y=1", "ignored", false), "http://a.roblox.com/x?y=1", "absolute")
assert.equal(targetOf("/x?y=1", "a.roblox.com", true), "https://a.roblox.com/x?y=1", "in a tunnel")
assert.equal(targetOf("/x", "a.roblox.com:8080", false), "http://a.roblox.com:8080/x", "with a port")

assert.equal(tunnelHost("WWW.Roblox.com:443"), "www.roblox.com")
assert.equal(tunnelHost("[::1]:443"), "::1")
assert.equal(tunnelHost("roblox.com"), "roblox.com")
assert.equal(tunnelHost("[::1"), null)

assert.deepEqual(lowerHeaders(["Host", "a", "Accept", "x", "accept", "y"]), { host: "a", accept: "x, y" })

const answered = toReply(
	{
		respond: {
			status: 201,
			headers: [
				["content-type", "text/plain"],
				["content-length", "99"],
				["content-encoding", "gzip"],
			],
			body: Buffer.from("hello"),
		},
	},
	"GET",
)
assert.ok(answered)
assert.equal(answered.status, 201)
assert.deepEqual(answered.headers, [
	["content-type", "text/plain"],
	["content-length", "5"],
])
assert.equal(
	toReply({ respond: { status: 200, headers: [], body: Buffer.from("x") } }, "HEAD")?.body.length,
	0,
)
assert.equal(toReply({ block: "BlockedByClient" }, "POST"), null, "a block drops the connection")
assert.equal(toReply({ send: true }, "GET"), null, "nothing is sent on")

/**
 * What the proxy needs of a test: the fields Network fills in.
 * @param {string} name
 * @returns {Owner}
 */
const testOwner = (name) => ({
	name,
	fakes: [],
	slows: [],
	missing: new Set(),
	offsite: new Set(),
	writes: [],
	served: 0,
	fuzzy: 0,
})

const recordings = new Recordings()
recordings.bodies.set("b0", Buffer.from('{"id":1}'))
recordings.bodies.set("b1", Buffer.from('{"id":2}'))
/**
 * @param {string} url
 * @param {string} body
 * @returns {RecordedEntry}
 */
const entry = (url, body) => ({
	key: `GET ${url}`,
	bare: `GET ${url}`,
	method: "GET",
	url,
	status: 200,
	headers: [["content-type", "application/json"]],
	body,
})
recordings.byTest.set("t", [entry("http://users.roblox.com/v1/users/1", "b0")])
recordings.byTest.set("_shared", [entry("https://users.roblox.com/v1/users/2", "b1")])

const network = new Network({ mode: "replay", recordings })
const owner = testOwner("t")
network.add(owner)
owner.fakes.push({
	match: "friends.roblox.com/v1/users/1/followers/count",
	response: { json: { count: 3 } },
	calls: [],
})

assert.ok(network.tunnels("users.roblox.com"), "Roblox gets a tunnel")
assert.ok(!network.tunnels("content-signature-2.cdn.mozilla.net"), "Firefox's own hosts don't")

/**
 * A plain HTTP request through the proxy, as Firefox sends one. Resolves with null if it was dropped.
 * @param {string} address
 * @param {string} method
 * @param {string} url
 * @param {string} [body]
 * @returns {Promise<{ status: number | undefined, text: string } | null>}
 */
const viaProxy = (address, method, url, body) =>
	new Promise((resolve) => {
		const [host, port] = address.split(":")
		const req = http.request({ host, port, method, path: url, agent: false }, (res) => {
			let text = ""
			res.on("data", (chunk) => (text += chunk))
			res.on("end", () => resolve({ status: res.statusCode, text }))
		})
		req.on("error", () => resolve(null))
		req.end(body)
	})

/**
 * An HTTPS request through a CONNECT tunnel.
 * @param {string} address
 * @param {Buffer | undefined} ca
 * @param {string} host
 * @param {string} path
 * @returns {Promise<{ status: number | undefined, text: string }>}
 */
const viaTunnel = (address, ca, host, path, method = "GET") =>
	new Promise((resolve, reject) => {
		const [proxyHost, proxyPort] = address.split(":")
		http.request({
			host: proxyHost,
			port: proxyPort,
			method: "CONNECT",
			path: `${host}:443`,
			agent: false,
		})
			.on("connect", (res, socket) => {
				if (res.statusCode !== 200) {
					socket.destroy()
					resolve({ status: res.statusCode, text: "" })
					return
				}

				const secured = tls.connect({
					socket,
					servername: host,
					ca,
					checkServerIdentity: () => undefined,
				})
				const req = http.request(
					{ method, path, headers: { host }, createConnection: () => secured },
					(answer) => {
						let text = ""
						answer.on("data", (chunk) => (text += chunk))
						answer.on("end", () => resolve({ status: answer.statusCode, text }))
					},
				)
				req.on("error", reject)
				req.end()
			})
			.on("error", reject)
			.end()
	})

const main = async () => {
	const openssl = findOpenssl()
	/** @type {{ key?: Buffer, cert?: Buffer }} */
	const certificate = openssl ? makeCertificate() : {}
	const proxy = await startProxy(network, { certificate })
	const port = await proxy.listen(owner)

	try {
		const replayed = await viaProxy(port.address, "GET", "http://users.roblox.com/v1/users/1")
		assert.deepEqual(replayed, { status: 200, text: '{"id":1}' }, "replayed from the owner's recording")
		assert.equal(owner.served, 1)

		const faked = await viaProxy(
			port.address,
			"GET",
			"http://friends.roblox.com/v1/users/1/followers/count",
		)
		assert.deepEqual(faked, { status: 200, text: '{"count":3}' }, "the owner's fake")

		const notOurs = await viaProxy(
			proxy.address,
			"GET",
			"http://friends.roblox.com/v1/users/1/followers/count",
		)
		assert.equal(notOurs, null, "another port's request never sees the test's faked read")
		assert.ok(network.orphan.missing.has("GET http://friends.roblox.com/v1/users/1/followers/count"))

		const write = await viaProxy(
			port.address,
			"POST",
			"http://friends.roblox.com/v1/users/1/request-friendship",
			"{}",
		)
		assert.equal(write, null, "a write is dropped")
		assert.deepEqual(owner.writes, ["POST http://friends.roblox.com/v1/users/1/request-friendship"])

		const missing = await viaProxy(port.address, "GET", "http://users.roblox.com/v1/users/9")
		assert.equal(missing, null)
		assert.ok(
			owner.missing.has("GET http://users.roblox.com/v1/users/9"),
			"a missing answer is the owner's",
		)

		if (openssl) {
			const secure = await viaTunnel(port.address, certificate.cert, "users.roblox.com", "/v1/users/2")
			assert.deepEqual(secure, { status: 200, text: '{"id":2}' }, "HTTPS through a tunnel")

			const sink = await viaTunnel(
				port.address,
				certificate.cert,
				"metrics.roblox.com",
				"/v1/x",
				"POST",
			)
			assert.deepEqual(sink, { status: 200, text: "{}" }, "telemetry is answered, never sent")

			const refused = await viaTunnel(
				port.address,
				certificate.cert,
				"content-signature-2.cdn.mozilla.net",
				"/",
			)
			assert.equal(refused.status, 502, "no tunnel to a host nothing answers for")
		} else {
			console.log("e2e proxy: no openssl, so the HTTPS tunnel is not checked")
		}
	} finally {
		port.close()
		proxy.close()
	}

	console.log("e2e proxy: all passing")
}

main().catch((err) => {
	console.error(err)
	process.exit(1)
})
