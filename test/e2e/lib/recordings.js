"use strict"

// Recorded responses: an index per test plus bodies stored once by hash. All of it stays out of git.

const crypto = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")
const { normalizeUrl, bareUrl } = require("./policy")

const DIR = path.join(__dirname, "..", ".recordings")
const BODIES = path.join(DIR, "bodies")
const SHARED = "_shared"

// Only these response headers are kept. Cookies, tokens and tracking ids never are.
const KEEP_HEADERS = new Set([
	"content-type",
	"content-range",
	"location",
	"access-control-allow-origin",
	"access-control-allow-credentials",
	"access-control-allow-headers",
	"access-control-allow-methods",
	"access-control-expose-headers",
	"content-security-policy",
	"x-frame-options",
	"cross-origin-opener-policy",
	"cross-origin-resource-policy",
	"timing-allow-origin",
])

const TEXT_TYPE = /^(text\/|application\/(json|javascript|x-javascript|xml)|image\/svg)/i

// Tokens Roblox puts in its pages, which must not be stored.
const SECRETS = [
	[/(<meta name="csrf-token" data-token=")[^"]*(")/g, "$1recorded$2"],
	[/("(?:csrfToken|xsrfToken|XsrfToken|csrf_token)"\s*:\s*")[^"]*(")/g, "$1recorded$2"],
	[/(data-(?:token|csrf)=")[A-Za-z0-9+/=_-]{8,}(")/g, "$1recorded$2"],
]

const parseJson = (data) => {
	try {
		return JSON.parse(data.toString("utf8"))
	} catch {
		return null
	}
}

// Endpoints that answer each entry of a batch. How a page groups entries into requests depends on timing,
// so a replay can ask for a mix no one request was recorded with.
const bodyBatch = (address, entries, wrap) => ({
	address,
	asked: (url, body) => {
		const list = body?.length ? parseJson(body) : null
		return Array.isArray(list) ? list.map((request) => request?.requestId) : null
	},
	entries,
	keyOf: (answer) => answer?.requestId,
	wrap,
})

// Ids in the query, repeated or comma separated. Roblox leaves out ids it has nothing for.
const queryBatch = (address, param, entries, keyOf, wrap) => ({
	address,
	param,
	asked: (url) => {
		const ids = new URL(url).searchParams.getAll(param).flatMap((value) => value.split(","))
		return ids.length ? ids : null
	},
	entries,
	keyOf: (answer) => {
		const id = keyOf(answer)
		return id === undefined || id === null ? undefined : String(id)
	},
	wrap,
	omits: true,
})

const dataOf = (json) => (Array.isArray(json?.data) ? json.data : null)
const listOf = (json) => (Array.isArray(json) ? json : null)
const inData = (list) => ({ data: list })
const asList = (list) => list

const BATCHES = [
	bodyBatch("POST https://assetdelivery.roblox.com/v2/assets/batch", listOf, asList),
	bodyBatch("POST https://thumbnails.roblox.com/v1/batch", dataOf, inData),
	queryBatch("GET https://games.roblox.com/v1/games", "universeIds", dataOf, (game) => game?.id, inData),
	queryBatch(
		"GET https://games.roblox.com/v1/games/multiget-place-details",
		"placeIds",
		listOf,
		(place) => place?.placeId,
		asList,
	),
	queryBatch(
		"GET https://thumbnails.roblox.com/v1/games/multiget/thumbnails",
		"universeIds",
		dataOf,
		(game) => game?.universeId,
		inData,
	),
	queryBatch(
		"GET https://thumbnails.roblox.com/v1/games/icons",
		"universeIds",
		dataOf,
		(icon) => icon?.targetId,
		inData,
	),
]

/** The query without the batched ids, so only requests that differ in nothing else are combined. */
const otherParams = (url, param) => {
	const parsed = new URL(url)
	parsed.searchParams.delete(param)
	return normalizeUrl(parsed.toString())
}

/** Whether a recorded 206 answered this Range header: "bytes=a-b" against "bytes a-b/size". */
const sameRange = (range, entry) => {
	const asked = /^bytes=(\d+)-(\d*)$/.exec(range.trim())
	const answered = /^bytes (\d+)-(\d+)\//.exec(
		entry.headers.find(([name]) => name === "content-range")?.[1] ?? "",
	)
	return !!asked && !!answered && asked[1] === answered[1] && (asked[2] === "" || asked[2] === answered[2])
}

const sha1 = (data) => crypto.createHash("sha1").update(data).digest("hex")

const requestKey = (method, url, body) =>
	`${method} ${normalizeUrl(url)}${body?.length ? ` #${sha1(body).slice(0, 12)}` : ""}`

const filterHeaders = (headers) =>
	headers
		.filter(({ name }) => KEEP_HEADERS.has(name.toLowerCase()))
		.map(({ name, value }) => [name.toLowerCase(), value])

const redact = (body, contentType) => {
	if (!TEXT_TYPE.test(contentType ?? "")) {
		return body
	}

	let text = body.toString("utf8")
	for (const [re, replacement] of SECRETS) {
		text = text.replace(re, replacement)
	}

	return Buffer.from(text, "utf8")
}

const fileOf = (name) => path.join(DIR, `${name.replace(/[^\w.-]+/g, "_")}.json`)

class Recordings {
	constructor() {
		this.byTest = new Map()
		this.bodies = new Map()
		this.writing = new Map()
		// Each key's responses in order. A key asked for more often than recorded gets the last one again.
		this.served = new Map()
		this.indexes = new WeakMap()
	}

	/** Loads every recording, so a test can use a response another test recorded. */
	load() {
		if (!fs.existsSync(DIR)) {
			return this
		}

		for (const file of fs.readdirSync(DIR)) {
			if (file.endsWith(".json")) {
				const data = JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8"))
				this.byTest.set(data.test, data.entries)
			}
		}

		return this
	}

	has(test) {
		return this.byTest.has(test)
	}

	/** Every host some recording answered for. */
	hosts() {
		if (!this.hostSet) {
			this.hostSet = new Set()
			for (const entries of this.byTest.values()) {
				for (const entry of entries) {
					this.hostSet.add(new URL(entry.url).hostname)
				}
			}
		}

		return this.hostSet
	}

	index(entries) {
		let index = this.indexes.get(entries)

		if (!index) {
			index = { key: new Map(), bare: new Map() }
			for (const entry of entries) {
				for (const [map, value] of [
					[index.key, entry.key],
					[index.bare, entry.bare],
				]) {
					map.set(value, [...(map.get(value) ?? []), entry])
				}
			}
			this.indexes.set(entries, index)
		}

		return index
	}

	/**
	 * For a batch endpoint, an answer put together from every recorded entry it asks for, own recording first.
	 * Null if it isn't one, or an entry was never recorded.
	 */
	batch(test, method, url, body) {
		const bare = `${method} ${bareUrl(url)}`
		const kind = BATCHES.find((candidate) => candidate.address === bare)
		const asked = kind?.asked(url, body)

		if (!asked) {
			return null
		}

		const pools = [this.byTest.get(test), this.byTest.get(SHARED), ...this.byTest.values()].filter(
			Boolean,
		)
		const others = kind.param ? otherParams(url, kind.param) : null
		const byId = new Map()
		const recordedAsked = new Set()
		let template = null

		for (const entries of pools) {
			for (const entry of this.index(entries).bare.get(bare) ?? []) {
				if (others !== null && otherParams(entry.url, kind.param) !== others) {
					continue
				}

				template ??= entry

				if (kind.omits && entry.status === 200) {
					for (const id of kind.asked(entry.url) ?? []) {
						recordedAsked.add(id)
					}
				}

				for (const answer of kind.entries(parseJson(this.body(entry))) ?? []) {
					const id = kind.keyOf(answer)
					if (id !== undefined && !byId.has(id)) {
						byId.set(id, answer)
					}
				}
			}
		}

		// An id a recording asked for and got nothing back for is one Roblox leaves out.
		const list = asked.filter((id) => byId.has(id) || !recordedAsked.has(id)).map((id) => byId.get(id))

		if (!template || list.some((answer) => answer === undefined)) {
			return null
		}

		return { entry: template, body: Buffer.from(JSON.stringify(kind.wrap(list))) }
	}

	/**
	 * Exact key first, own recording first. Then the same address with any query or body. A ranged request
	 * gets the answer recorded for that range, as the parts of a file can be asked for in any order.
	 */
	find(test, method, url, body, range) {
		const key = requestKey(method, url, body)
		const bare = `${method} ${bareUrl(url)}`
		const pools = [this.byTest.get(test), this.byTest.get(SHARED), ...this.byTest.values()].filter(
			Boolean,
		)

		for (const exact of [true, false]) {
			for (const entries of pools) {
				const hits = this.index(entries)[exact ? "key" : "bare"].get(exact ? key : bare)

				const part = range && hits?.find((entry) => sameRange(range, entry))

				if (part) {
					return { entry: part, exact }
				}

				if (hits) {
					// Counted per test, so a test sees the same responses alone as in a full run.
					const seen = `${test}|${exact ? key : bare}`
					const count = this.served.get(seen) ?? 0
					this.served.set(seen, count + 1)
					return { entry: hits[Math.min(count, hits.length - 1)], exact }
				}
			}
		}

		return null
	}

	body(entry) {
		if (!entry.body) {
			return Buffer.alloc(0)
		}

		let data = this.bodies.get(entry.body)

		if (!data) {
			data = fs.readFileSync(path.join(BODIES, entry.body))
			this.bodies.set(entry.body, data)
		}

		return data
	}

	/** Starts a fresh recording for a test, replacing its old one when saved. */
	begin(test) {
		this.writing.set(test, [])
	}

	add(test, { method, url, requestBody, status, headers, body }) {
		const name = this.writing.has(test) ? test : SHARED
		if (!this.writing.has(name)) {
			this.writing.set(name, [])
		}

		const kept = filterHeaders(headers)
		const type = kept.find(([name]) => name === "content-type")?.[1]
		let hash = null

		if (body?.length) {
			const clean = redact(body, type)
			hash = sha1(clean)
			fs.mkdirSync(BODIES, { recursive: true })
			const file = path.join(BODIES, hash)
			if (!fs.existsSync(file)) {
				fs.writeFileSync(file, clean)
			}
		}

		this.writing.get(name).push({
			key: requestKey(method, url, requestBody),
			bare: `${method} ${bareUrl(url)}`,
			method,
			url,
			status,
			headers: kept,
			body: hash,
		})
	}

	save(test) {
		const entries = this.writing.get(test)
		if (!entries) {
			return
		}

		fs.mkdirSync(DIR, { recursive: true })
		fs.writeFileSync(
			fileOf(test),
			JSON.stringify({ test, recordedAt: new Date().toISOString(), entries }),
		)
		this.byTest.set(test, entries)
		this.hostSet = null
		this.writing.delete(test)
	}

	/** Requests no test owned, merged with older runs' so recording one test keeps the others' entries. */
	saveShared() {
		const fresh = this.writing.get(SHARED)
		if (!fresh) {
			return
		}

		const keys = new Set(fresh.map((entry) => entry.key))
		const kept = (this.byTest.get(SHARED) ?? []).filter((entry) => !keys.has(entry.key))
		this.writing.set(SHARED, [...kept, ...fresh])
		this.save(SHARED)
	}

	/** Drops bodies no recording points at any more. */
	prune() {
		if (!fs.existsSync(BODIES)) {
			return 0
		}

		const used = new Set()
		for (const entries of this.byTest.values()) {
			for (const entry of entries) {
				used.add(entry.body)
			}
		}

		let removed = 0
		for (const file of fs.readdirSync(BODIES)) {
			if (!used.has(file)) {
				fs.rmSync(path.join(BODIES, file))
				removed++
			}
		}

		return removed
	}
}

module.exports = { Recordings, RECORDINGS_DIR: DIR }
