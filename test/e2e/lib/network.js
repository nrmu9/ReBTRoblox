// @ts-check
"use strict"

// Every request the browser makes passes through here: replayed, recorded, faked, or blocked.

/**
 * @import { Browser, CDPSession, Page, Protocol } from "puppeteer-core"
 * @import { Decision, FakeResponse, Header, Mode, Owner, Reply, Tally } from "./types"
 * @import { Recordings } from "./recordings"
 */

const { classify, isRoblox, matchesRule } = require("./policy")

// A browser fetches some images on its own (touch icons), and a missing picture breaks nothing of ours.
// Thumbnail addresses have no extension.
/** @param {string} url */
const isImage = (url) =>
	/\.(png|jpe?g|gif|webp|svg|ico)(\?|$)/i.test(url.split("#")[0] ?? "") ||
	url.startsWith("https://tr.rbxcdn.com/")

/** @param {number | undefined} ms */
const sleep = (ms) => (ms ? new Promise((resolve) => setTimeout(resolve, ms)) : null)

/** @param {unknown} value */
const json = (value) => Buffer.from(JSON.stringify(value))

/** @type {Reply} */
const SINK_RESPONSE = { status: 200, headers: [["content-type", "application/json"]], body: json({}) }

/**
 * @param {FakeResponse} fake
 * @returns {Reply}
 */
const toResponse = (fake) => {
	const body =
		fake.json !== undefined
			? json(fake.json)
			: Buffer.from(fake.body ?? "", fake.base64 ? "base64" : "utf8")
	const headers = Object.entries(fake.headers ?? {}).map(
		([name, value]) => /** @type {Header} */ ([name.toLowerCase(), value]),
	)

	if (!headers.some(([name]) => name === "content-type")) {
		headers.push(["content-type", fake.json !== undefined ? "application/json" : "text/plain"])
	}

	return { status: fake.status ?? 200, headers, body }
}

/**
 * Cross-origin page fetches need these to read a faked or replayed answer.
 * @param {Header[]} headers
 * @param {string | undefined} origin
 * @returns {Header[]}
 */
const withCors = (headers, origin) => {
	if (!origin || origin === "null") {
		return headers
	}

	const rest = headers.filter(
		([name]) => name !== "access-control-allow-origin" && name !== "access-control-allow-credentials",
	)
	return [...rest, ["access-control-allow-origin", origin], ["access-control-allow-credentials", "true"]]
}

/**
 * Every preflight is answered yes: a request it lets through still meets the write guard.
 * @param {Record<string, string>} headers
 * @returns {Reply}
 */
const preflight = (headers) => ({
	status: 204,
	headers: withCors(
		[
			["access-control-allow-methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS"],
			["access-control-allow-headers", headers["access-control-request-headers"] || "content-type"],
			["access-control-max-age", "600"],
		],
		headers["origin"],
	),
	body: Buffer.alloc(0),
})

/** @param {Record<string, string> | undefined} headers */
const lowerKeys = (headers) =>
	Object.fromEntries(Object.entries(headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]))

class Network {
	/** @param {{ mode: Mode, recordings: Recordings }} options */
	constructor({ mode, recordings }) {
		this.mode = mode
		this.recordings = recordings
		/** @type {Set<Owner>} */
		this.tests = new Set()
		/** @type {Map<string, Owner>} */
		this.frames = new Map()
		// Requests no running test can be blamed for: the background, mostly.
		/** @type {Tally} */
		this.orphan = {
			name: null,
			missing: new Set(),
			offsite: new Set(),
			writes: [],
			fakes: [],
			fuzzy: 0,
			served: 0,
		}
	}

	/** @param {Owner} test */
	add(test) {
		this.tests.add(test)
	}

	/** @param {Owner} test */
	remove(test) {
		this.tests.delete(test)
		// The background may still be finishing what the test started, so its fakes keep answering that.
		this.orphan.fakes.push(...test.fakes)
		for (const [frame, owner] of this.frames) {
			if (owner === test) {
				this.frames.delete(frame)
			}
		}
	}

	/**
	 * Whether the replay proxy opens a tunnel to a host: Roblox's, and any other with a recording.
	 * @param {string | null} host
	 */
	tunnels(host) {
		return !!host && (isRoblox(`https://${host}/`) || this.recordings.hosts().has(host))
	}

	/**
	 * @param {string} frameId
	 * @param {Owner} test
	 */
	claimFrame(frameId, test) {
		this.frames.set(frameId, test)
	}

	/**
	 * A test's own fakes come first. Writes then try any running test's fakes, as a page action can make the
	 * background write. Reads stay with their owner, so one test's faked answers never reach another's pages.
	 * @param {Owner | null} owner
	 * @param {string} method
	 * @param {string} url
	 * @param {Buffer | null} body
	 */
	findFake(owner, method, url, body) {
		/** @type {Tally[]} */
		const others =
			classify(method, url) === "write" ? [...this.tests, ...(owner ? [] : [this.orphan])] : []

		for (const test of [owner, ...others]) {
			for (const rule of test?.fakes ?? []) {
				if (!matchesRule(rule, method, url)) {
					continue
				}

				// A function answers from the request, or passes it on with null.
				const response =
					typeof rule.response === "function"
						? rule.response({ method, url, body: body?.toString("utf8") ?? null })
						: rule.response

				if (response) {
					rule.calls.push({
						method,
						url,
						at: Date.now(),
						from: owner === test ? "page" : "elsewhere",
					})
					return toResponse(response)
				}
			}
		}

		return null
	}

	/**
	 * How long a test asked for this request's answer to be held back.
	 * @param {Owner | null} owner
	 * @param {string} method
	 * @param {string} url
	 */
	delayOf(owner, method, url) {
		return owner?.slows.find((rule) => matchesRule(rule, method, url))?.ms ?? 0
	}

	/**
	 * Decides what happens to one request. Returns { respond } with a response, { block } with a reason,
	 * or { send: true } to let it reach the network.
	 * @param {Owner | null} owner
	 * @param {string} method
	 * @param {string} url
	 * @param {Record<string, string>} headers With lowercase names.
	 * @param {Buffer | null} body
	 * @returns {Decision}
	 */
	decide(owner, method, url, headers, body) {
		const decision = this.choose(owner, method, url, headers, body)
		decision.delay = this.delayOf(owner, method, url)
		const traced = owner ?? this.orphan
		traced.trace?.push(
			`${decision.why.padEnd(8)} ${decision.respond ? decision.respond.status : "   "} ${method} ${url}`,
		)
		return decision
	}

	/**
	 * @param {Owner | null} owner
	 * @param {string} method
	 * @param {string} url
	 * @param {Record<string, string>} headers
	 * @param {Buffer | null} body
	 * @returns {Decision}
	 */
	choose(owner, method, url, headers, body) {
		const test = owner ?? this.orphan
		const kind = classify(method, url)

		if (kind === "pass") {
			return { send: true, why: "pass" }
		}

		if (kind === "preflight") {
			// A request a fake will answer gets its yes here too, as the real site may not be asked.
			const asked = String(headers["access-control-request-method"] ?? "").toUpperCase()
			const faked = (owner?.fakes ?? []).some((rule) => matchesRule(rule, asked, url))

			return this.mode === "replay" || faked
				? { respond: preflight(headers), why: "cors" }
				: { send: true, why: "cors" }
		}

		const fake = this.findFake(owner, method, url, body)
		if (fake) {
			return { respond: { ...fake, headers: withCors(fake.headers, headers["origin"]) }, why: "faked" }
		}

		if (kind === "sink") {
			return {
				respond: { ...SINK_RESPONSE, headers: withCors(SINK_RESPONSE.headers, headers["origin"]) },
				why: "sink",
			}
		}

		if (kind === "write") {
			test.writes.push(`${method} ${url}`)
			return { block: "BlockedByClient", why: "BLOCKED" }
		}

		if (this.mode !== "replay") {
			return { send: true, why: "sent" }
		}

		const found = this.recordings.find(owner?.name ?? null, method, url, body, headers["range"])

		if (!found) {
			if (isRoblox(url) && !isImage(url)) {
				test.missing.add(`${method} ${url}`)
				test.onProblem?.()
			} else {
				test.offsite.add(`${method} ${url}`)
			}

			return { block: "InternetDisconnected", why: "MISSING" }
		}

		// A batch grouped unlike the recording is put together from the recorded entries.
		const merged = found.exact ? null : this.recordings.batch(owner?.name ?? null, method, url, body)

		test.served++
		if (!found.exact && !merged) {
			test.fuzzy++
		}

		const { entry } = merged ?? found
		const hasCors = entry.headers.some(([name]) => name === "access-control-allow-origin")

		return {
			respond: {
				status: entry.status,
				headers: hasCors ? withCors(entry.headers, headers["origin"]) : entry.headers,
				body: method === "HEAD" ? Buffer.alloc(0) : (merged?.body ?? this.recordings.body(entry)),
			},
			why: found.exact ? "replayed" : merged ? "merged" : "loosely",
		}
	}

	/**
	 * Called with every answer that reached the network, when recording.
	 * @param {Owner | null} owner
	 * @param {import("./recordings").Recorded} answer
	 */
	record(owner, { method, url, requestBody, status, headers, body }) {
		if (this.mode !== "record" || classify(method, url) !== "read") {
			return
		}

		// Roblox's first answer to a POST is a 403 asking for a token. The retry's answer is the one to keep.
		if (status === 403 && headers.some(({ name }) => name.toLowerCase() === "x-csrf-token")) {
			return
		}

		// Replayed, a rate limit would hold the extension's later requests back and make runs slow and flaky.
		if (status === 429) {
			return
		}

		this.recordings.add(owner?.name ?? "_shared", { method, url, requestBody, status, headers, body })
	}

	/**
	 * Browser level, so the extension's service worker is covered as well as every page.
	 * @param {Browser} browser
	 */
	async attachChrome(browser) {
		const session = await browser.target().createCDPSession()
		/** @type {Protocol.Fetch.RequestStage[]} */
		const stages = this.mode === "record" ? ["Request", "Response"] : ["Request"]

		session.on("Fetch.requestPaused", (event) => {
			this.onChromePaused(session, event).catch(() => {
				// The request went away (a page closed or navigated). Nothing to answer.
			})
		})

		await session.send("Fetch.enable", {
			patterns: stages.map((requestStage) => ({ urlPattern: "*", requestStage })),
		})

		return session
	}

	/**
	 * @param {CDPSession} session
	 * @param {Protocol.Fetch.RequestPausedEvent} event
	 */
	async onChromePaused(session, event) {
		const { requestId, request, frameId } = event
		const owner = this.frames.get(frameId) ?? null
		const body = requestBody(request)

		if (event.responseStatusCode !== undefined || event.responseErrorReason !== undefined) {
			const status = event.responseStatusCode
			if (event.responseErrorReason === undefined && status !== undefined) {
				let data = Buffer.alloc(0)

				if (request.method !== "HEAD" && (status < 300 || status >= 400) && status !== 204) {
					const res = await session.send("Fetch.getResponseBody", { requestId }).catch(() => null)
					if (res) {
						data = Buffer.from(res.body, res.base64Encoded ? "base64" : "utf8")
					}
				}

				this.record(owner, {
					method: request.method,
					url: request.url,
					requestBody: body,
					status,
					headers: event.responseHeaders ?? [],
					body: data,
				})
			}

			await session.send("Fetch.continueRequest", { requestId })
			return
		}

		const decision = this.decide(owner, request.method, request.url, lowerKeys(request.headers), body)
		await sleep(decision.delay)

		if (decision.respond) {
			const { status, headers, body: data } = decision.respond
			await session.send("Fetch.fulfillRequest", {
				requestId,
				responseCode: status,
				responseHeaders: headers.map(([name, value]) => ({ name, value })),
				body: data.toString("base64"),
			})
		} else if (decision.block) {
			await session.send("Fetch.failRequest", { requestId, errorReason: decision.block })
		} else {
			await session.send("Fetch.continueRequest", { requestId })
		}
	}

	/**
	 * Firefox live runs, per page: the add-on's own requests are not covered. Replays go through the
	 * proxy (lib/proxy.js) instead, which sees all of them.
	 * @param {Page} page
	 * @param {Owner} test
	 */
	async attachFirefoxPage(page, test) {
		await page.setRequestInterception(true)

		page.on("request", (request) => {
			const method = request.method()
			const url = request.url()
			// WebDriver BiDi gives no request bodies, so POSTs match their recording by address alone.
			const decision = this.decide(test, method, url, lowerKeys(request.headers()), null)

			const answer = async () => {
				await sleep(decision.delay)

				if (decision.respond) {
					await request.respond({
						status: decision.respond.status,
						headers: Object.fromEntries(decision.respond.headers),
						body: decision.respond.body,
					})
				} else if (decision.block) {
					await request.abort(
						decision.block === "BlockedByClient" ? "blockedbyclient" : "internetdisconnected",
					)
				} else {
					await request.continue()
				}
			}

			// A page that closed meanwhile leaves nothing to answer.
			answer().catch(() => {})
		})
	}
}

/** @param {Protocol.Network.Request} request */
const requestBody = (request) => {
	if (request.postDataEntries?.length) {
		return Buffer.concat(request.postDataEntries.map((entry) => Buffer.from(entry.bytes ?? "", "base64")))
	}

	return request.postData ? Buffer.from(request.postData) : null
}

exports.Network = Network
