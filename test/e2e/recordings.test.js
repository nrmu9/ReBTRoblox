// @ts-check
"use strict"

// Checks that replay puts batches together from recorded answers when a page groups ids differently.

const assert = require("node:assert/strict")
const { Recordings } = require("./lib/recordings")

const GAMES = "https://games.roblox.com/v1/games"
const THUMBS = "https://thumbnails.roblox.com/v1/games/multiget/thumbnails"

/**
 * Recordings holding given answers, with bodies kept in memory instead of on disk.
 * @param {string} bare
 * @param {{ url: string, json: unknown }[]} entries
 */
const recorded = (bare, entries) => {
	const recordings = new Recordings()
	recordings.byTest.set(
		"t",
		entries.map(({ url, json }, index) => {
			recordings.bodies.set(`b${index}`, Buffer.from(JSON.stringify(json)))
			return {
				key: `GET ${url}`,
				bare: `GET ${bare}`,
				method: "GET",
				url,
				status: 200,
				headers: [],
				body: `b${index}`,
			}
		}),
	)
	return recordings
}

/**
 * @param {Recordings} recordings
 * @param {string} url
 */
const merged = (recordings, url) => {
	const result = recordings.batch("t", "GET", url, null)
	return result ? JSON.parse(result.body.toString("utf8")) : null
}

const games = recorded(GAMES, [
	{ url: `${GAMES}?universeIds=1,2`, json: { data: [{ id: 1 }, { id: 2 }] } },
	{ url: `${GAMES}?universeIds=3,4`, json: { data: [{ id: 3 }] } },
])

assert.deepEqual(merged(games, `${GAMES}?universeIds=3%2C1`), { data: [{ id: 3 }, { id: 1 }] }, "regrouped")
assert.deepEqual(merged(games, `${GAMES}?universeIds=4,2`), { data: [{ id: 2 }] }, "left out like Roblox did")
assert.equal(merged(games, `${GAMES}?universeIds=1,9`), null, "never recorded")

const thumbs = recorded(THUMBS, [
	{ url: `${THUMBS}?universeIds=1&size=768x432`, json: { data: [{ universeId: 1 }] } },
])

assert.ok(merged(thumbs, `${THUMBS}?universeIds=1&size=768x432`), "same other params")
assert.equal(merged(thumbs, `${THUMBS}?universeIds=1&size=480x270`), null, "other params differ")

console.log("e2e recordings: all passing")
