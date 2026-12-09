// @ts-check
"use strict"

// Recorded responses: an index per test plus bodies stored once by hash. All of it stays out of git.

/**
 * @import { Protocol } from "puppeteer-core"
 * @import { Header, RecordedEntry, RecordingFile } from "./types"
 */

/**
 * An answer that reached the network while recording.
 * @typedef {object} Recorded
 * @property {string} method
 * @property {string} url
 * @property {Buffer | null} requestBody
 * @property {number} status
 * @property {Protocol.Fetch.HeaderEntry[]} headers
 * @property {Buffer} body
 */

/**
 * An endpoint whose answer lists one entry per id asked for.
 * @typedef {object} BatchKind
 * @property {string} address Method and address without the query.
 * @property {string} [param] The query parameter holding the ids.
 * @property {(url: string, body?: Buffer | null) => unknown[] | null} asked
 * @property {(json: unknown) => unknown[] | null} entries
 * @property {(answer: unknown) => unknown} keyOf
 * @property {(list: unknown[]) => unknown} wrap
 * @property {boolean} [omits] Roblox leaves out ids it has nothing for.
 */

/** @typedef {{ key: Map<string, RecordedEntry[]>, bare: Map<string, RecordedEntry[]> }} Index */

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
/** @type {[RegExp, string][]} */
const REDACTIONS = [
	[/(<meta name="csrf-token" data-token=")[^"]*(")/g, "$1recorded$2"],
	[/("(?:csrfToken|xsrfToken|XsrfToken|csrf_token)"\s*:\s*")[^"]*(")/g, "$1recorded$2"],
	[/(data-(?:token|csrf)=")[A-Za-z0-9+/=_-]{8,}(")/g, "$1recorded$2"],
]

/**
 * @param {Buffer} data
 * @returns {unknown}
 */
const parseJson = (data) => {
	try {
		return JSON.parse(data.toString("utf8"))
	} catch {
		return null
	}
}

/**
 * A field of a parsed JSON value, if it is an object.
 * @param {unknown} value
 * @param {string} name
 */
const fieldOf = (value, name) =>
	value && typeof value === "object" ? /** @type {Record<string, unknown>} */ (value)[name] : undefined

// Endpoints that answer each entry of a batch. How a page groups entries into requests depends on timing,
// so a replay can ask for a mix no one request was recorded with.
/**
 * @param {string} address
 * @param {BatchKind["entries"]} entries
 * @param {BatchKind["wrap"]} wrap
 * @returns {BatchKind}
 */
const bodyBatch = (address, entries, wrap) => ({
	address,
	asked: (_url, body) => {
		const list = body?.length ? parseJson(body) : null
		return Array.isArray(list) ? list.map((request) => fieldOf(request, "requestId")) : null
	},
	entries,
	keyOf: (answer) => fieldOf(answer, "requestId"),
	wrap,
})

/**
 * Ids in the query, repeated or comma separated. Roblox leaves out ids it has nothing for.
 * @param {string} address
 * @param {string} param
 * @param {BatchKind["entries"]} entries
 * @param {BatchKind["keyOf"]} keyOf
 * @param {BatchKind["wrap"]} wrap
 * @returns {BatchKind}
 */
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

/** @param {unknown} json */
const dataOf = (json) => {
	const data = fieldOf(json, "data")
	return Array.isArray(data) ? data : null
}
/** @param {unknown} json */
const listOf = (json) => (Array.isArray(json) ? json : null)
/** @param {unknown[]} list */
const inData = (list) => ({ data: list })
/** @param {unknown[]} list */
const asList = (list) => list

const BATCHES = [
	bodyBatch("POST https://assetdelivery.roblox.com/v2/assets/batch", listOf, asList),
	bodyBatch("POST https://thumbnails.roblox.com/v1/batch", dataOf, inData),
	queryBatch(
		"GET https://games.roblox.com/v1/games",
		"universeIds",
		dataOf,
		(game) => fieldOf(game, "id"),
		inData,
	),
	queryBatch(
		"GET https://games.roblox.com/v1/games/multiget-place-details",
		"placeIds",
		listOf,
		(place) => fieldOf(place, "placeId"),
		asList,
	),
	queryBatch(
		"GET https://thumbnails.roblox.com/v1/games/multiget/thumbnails",
		"universeIds",
		dataOf,
		(game) => fieldOf(game, "universeId"),
		inData,
	),
	queryBatch(
		"GET https://thumbnails.roblox.com/v1/games/icons",
		"universeIds",
		dataOf,
		(icon) => fieldOf(icon, "targetId"),
		inData,
	),
]

/**
 * The query without the batched ids, so only requests that differ in nothing else are combined.
 * @param {string} url
 * @param {string} param
 */
const otherParams = (url, param) => {
	const parsed = new URL(url)
	parsed.searchParams.delete(param)
	return normalizeUrl(parsed.toString())
}

/**
 * Whether a recorded 206 answered this Range header: "bytes=a-b" against "bytes a-b/size".
 * @param {string} range
 * @param {RecordedEntry} entry
 */
const sameRange = (range, entry) => {
	const asked = /^bytes=(\d+)-(\d*)$/.exec(range.trim())
	const answered = /^bytes (\d+)-(\d+)\//.exec(
		entry.headers.find(([name]) => name === "content-range")?.[1] ?? "",
	)
	return !!asked && !!answered && asked[1] === answered[1] && (asked[2] === "" || asked[2] === answered[2])
}

/** @param {Buffer} data */
const sha1 = (data) => crypto.createHash("sha1").update(data).digest("hex")

/**
 * @param {string} method
 * @param {string} url
 * @param {Buffer | null} body
 */
const requestKey = (method, url, body) =>
	`${method} ${normalizeUrl(url)}${body?.length ? ` #${sha1(body).slice(0, 12)}` : ""}`

/** @param {Protocol.Fetch.HeaderEntry[]} headers */
const filterHeaders = (headers) =>
	headers
		.filter(({ name }) => KEEP_HEADERS.has(name.toLowerCase()))
		.map(({ name, value }) => /** @type {Header} */ ([name.toLowerCase(), value]))

/**
 * @param {Buffer} body
 * @param {string | undefined} contentType
 */
const redact = (body, contentType) => {
	if (!TEXT_TYPE.test(contentType ?? "")) {
		return body
	}

	let text = body.toString("utf8")
	for (const [re, replacement] of REDACTIONS) {
		text = text.replace(re, replacement)
	}

	return Buffer.from(text, "utf8")
}

/** @param {string} name */
const fileOf = (name) => path.join(DIR, `${name.replace(/[^\w.-]+/g, "_")}.json`)

class Recordings {
	constructor() {
		/** @type {Map<string, RecordedEntry[]>} */
		this.byTest = new Map()
		/** @type {Map<string, Buffer>} */
		this.bodies = new Map()
		/** @type {Map<string, RecordedEntry[]>} */
		this.writing = new Map()
		// Each key's responses in order. A key asked for more often than recorded gets the last one again.
		/** @type {Map<string, number>} */
		this.served = new Map()
		/** @type {WeakMap<RecordedEntry[], Index>} */
		this.indexes = new WeakMap()
		/** @type {Set<string> | null} */
		this.hostSet = null
	}

	/** Loads every recording, so a test can use a response another test recorded. */
	load() {
		if (!fs.existsSync(DIR)) {
			return this
		}

		for (const file of fs.readdirSync(DIR)) {
			if (file.endsWith(".json")) {
				/** @type {RecordingFile} */
				const data = JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8"))
				this.byTest.set(data.test, data.entries)
			}
		}

		return this
	}

	/** @param {string} test */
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

	/** @param {RecordedEntry[]} entries */
	index(entries) {
		let index = this.indexes.get(entries)

		if (!index) {
			index = { key: new Map(), bare: new Map() }
			for (const entry of entries) {
				/** @type {[Map<string, RecordedEntry[]>, string][]} */
				const keys = [
					[index.key, entry.key],
					[index.bare, entry.bare],
				]
				for (const [map, value] of keys) {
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
	 * @param {string | null} test
	 * @param {string} method
	 * @param {string} url
	 * @param {Buffer | null} body
	 */
	batch(test, method, url, body) {
		const bare = `${method} ${bareUrl(url)}`
		const kind = BATCHES.find((candidate) => candidate.address === bare)
		const asked = kind?.asked(url, body)

		if (!kind || !asked) {
			return null
		}

		const pools = this.pools(test)
		const { param } = kind
		const others = param ? otherParams(url, param) : null
		/** @type {Map<unknown, unknown>} */
		const byId = new Map()
		/** @type {Set<unknown>} */
		const recordedAsked = new Set()
		/** @type {RecordedEntry | null} */
		let template = null

		for (const entries of pools) {
			for (const entry of this.index(entries).bare.get(bare) ?? []) {
				if (param && otherParams(entry.url, param) !== others) {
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
	 * @param {string | null} test
	 * @param {string} method
	 * @param {string} url
	 * @param {Buffer | null} body
	 * @param {string | undefined} range
	 * @returns {{ entry: RecordedEntry, exact: boolean } | null}
	 */
	find(test, method, url, body, range) {
		const key = requestKey(method, url, body)
		const bare = `${method} ${bareUrl(url)}`
		const pools = this.pools(test)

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
					const entry = hits[Math.min(count, hits.length - 1)]
					if (entry) {
						return { entry, exact }
					}
				}
			}
		}

		return null
	}

	/**
	 * The test's own recording, then the shared one, then every other.
	 * @param {string | null} test
	 */
	pools(test) {
		return [
			test === null ? undefined : this.byTest.get(test),
			this.byTest.get(SHARED),
			...this.byTest.values(),
		].filter((entries) => entries !== undefined)
	}

	/** @param {RecordedEntry} entry */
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

	/**
	 * Starts a fresh recording for a test, replacing its old one when saved.
	 * @param {string} test
	 */
	begin(test) {
		this.writing.set(test, [])
	}

	/**
	 * @param {string} test
	 * @param {Recorded} answer
	 */
	add(test, { method, url, requestBody, status, headers, body }) {
		const name = this.writing.has(test) ? test : SHARED
		let writing = this.writing.get(name)
		if (!writing) {
			writing = []
			this.writing.set(name, writing)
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

		writing.push({
			key: requestKey(method, url, requestBody),
			bare: `${method} ${bareUrl(url)}`,
			method,
			url,
			status,
			headers: kept,
			body: hash,
		})
	}

	/** @param {string} test */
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

		/** @type {Set<string | null>} */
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

exports.Recordings = Recordings
exports.RECORDINGS_DIR = DIR
