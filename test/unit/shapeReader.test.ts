import { test } from "node:test"
import assert from "node:assert/strict"
import {
	arrayOf,
	asId,
	asRecord,
	bool,
	dict,
	field,
	list,
	listOf,
	looseId,
	num,
	oneOf,
	opt,
	readPage,
	shape,
	str,
	type Read,
} from "@/api/check"
import { endpointOf, loadEndpoints } from "@/api"
import { readProfile } from "@/api/endpoints/profiles"

await loadEndpoints()

const readCreator = shape({ id: asId, type: oneOf(["User", "Group"]) })

const readGame = shape({
	id: asId,
	name: str,
	playing: opt(num, null),
	description: opt(str, ""),
	isFeatured: opt(bool),
	creator: opt(readCreator, null),
	tags: opt(list(str), []),
})

type Game = Read<typeof readGame>

test("shape keeps the fields it names and types them", () => {
	const game: Game | null = readGame({
		id: 1,
		name: "Crossroads",
		playing: 12,
		description: "d",
		isFeatured: true,
		creator: { id: 2, type: "Group", name: "dropped" },
		tags: ["a", 3, "b"],
		extra: "dropped",
	})

	assert.deepEqual(game, {
		id: 1,
		name: "Crossroads",
		playing: 12,
		description: "d",
		isFeatured: true,
		creator: { id: 2, type: "Group" },
		tags: ["a", "b"],
	})
})

test("missing optional fields fall back or are left out", () => {
	assert.deepEqual(readGame({ id: 1, name: "n", playing: null, creator: { id: 0, type: "User" } }), {
		id: 1,
		name: "n",
		playing: null,
		description: "",
		creator: null,
		tags: [],
	})
	assert.equal("isFeatured" in (readGame({ id: 1, name: "n" }) ?? {}), false)
})

test("a refused required field rejects the record, and a list skips it", () => {
	const page: unknown = { data: [{ id: 1, name: "a" }, { id: 2 }, null], nextPageCursor: "c" }

	assert.equal(readGame({ id: "1", name: "n" }), null)
	assert.equal(readGame({ name: "n" }), null)
	assert.equal(readGame([]), null)
	assert.deepEqual(
		readPage(page, readGame)?.items.map((game) => game.id),
		[1],
	)
})

test("raw readers refuse a typed value, whose unlisted fields are gone", () => {
	const game = readGame({ id: 1, name: "n", playing: 3 })
	const raw: unknown = game
	const sent: Record<string, unknown> = { id: 1 }

	assert.equal(field(raw, "playing"), 3)
	assert.equal(field(sent, "id"), 1)
	assert.deepEqual(
		arrayOf([game], (item) => item),
		[game],
	)

	// Never run: each line reads a typed value by key.
	const typos = () => {
		// @ts-expect-error read game.playing instead
		field(game, "playing")
		// @ts-expect-error a typed value also when it may be null
		field(game ?? undefined, "creator", "id")
		// @ts-expect-error a page reader takes the answer as sent
		readPage({ data: [] }, readGame)
		// @ts-expect-error same for listOf
		listOf(game, "tags", str)
		// @ts-expect-error and asRecord
		asRecord(game)
	}
	assert.equal(typeof typos, "function")
})

test("inherited keys aren't read as fields", () => {
	assert.equal(shape({ constructor: str })({}), null)
})

test("ids may come as digit strings, and records keyed by name skip refused values", () => {
	assert.deepEqual(list(looseId)([5, "6", "x", -1, "07"]), [5, 6, 7])
	assert.deepEqual(dict(shape({ url: str }))({ x: { url: "u" }, facebook: null, twitch: {} }), {
		x: { url: "u" },
	})
})

test("a profile keeps the components the features read", () => {
	// Recorded from a community profile.
	const profile = readProfile({
		profileType: "Community",
		profileId: "650266",
		components: {
			About: {
				name: "Trade.",
				description: "Join",
				socialLinks: { facebook: null, x: { url: "https://x.com/a", target: "a" } },
				nameHistory: [],
			},
			Actions: { buttons: [{ type: "JoinCommunity" }], contextual: ["CopyLink", "Report"] },
			CoverPhoto: { coverPhotoId: null },
		},
	})

	assert.deepEqual(profile, {
		profileId: 650266,
		components: {
			About: {
				name: "Trade.",
				description: "Join",
				socialLinks: { x: { url: "https://x.com/a" } },
				nameHistory: [],
			},
			Actions: { buttons: [{ type: "JoinCommunity" }], contextual: ["CopyLink", "Report"] },
		},
	})
})

test("a user profile's menu reads the same flat or grouped", () => {
	// Recorded: most user profiles send the menu as groups.
	const grouped = readProfile({
		profileId: 161,
		components: {
			Actions: { buttons: [{ type: "AddFriend" }], contextual: [["Follow", "Unblock", "Report"]] },
		},
	})

	assert.deepEqual(grouped?.components.Actions?.contextual, ["Follow", "Unblock", "Report"])
})

test("an avatar keeps each asset's meta whole, for the renderer", () => {
	// Recorded, with a meta key the engine doesn't read.
	const avatar = endpointOf("avatar.ofUser").parse({
		scales: { height: 1, width: 1, head: 1, depth: 1, proportion: 0, bodyType: 0 },
		playerAvatarType: "R15",
		bodyColor3s: { headColor3: "CDCDCD", torsoColor3: "CDCDCD" },
		assets: [
			{
				id: 301819935,
				name: "Oakley's Hair",
				assetType: { id: 41, name: "HairAccessory" },
				meta: { order: 11, version: 1, headShape: "x", position: "bad" },
			},
			{ id: 5, name: "No type" },
		],
		emotes: [],
	})

	assert.deepEqual(avatar?.assets, [
		{
			id: 301819935,
			name: "Oakley's Hair",
			assetType: { id: 41 },
			meta: { headShape: "x", order: 11, version: 1 },
		},
	])
	assert.equal(avatar?.playerAvatarType, "R15")
	assert.equal(endpointOf("avatar.ofUser").parse({ assets: [] }), null, "no body colors")
})
