import { test } from "node:test"
import { endpointOf, loadEndpoints } from "@/api"
import assert from "node:assert/strict"
import {
	matchesFilter,
	mostPlayedTogether,
	parseRobloxLink,
	sortCommunities,
	sumVisits,
} from "@/features/social/parse"

await loadEndpoints()

const playedTogether = (json: unknown, userId: number) =>
	mostPlayedTogether(endpointOf("profiles.insights").parse(json) ?? [], userId)

test("only Roblox links that show their own address become rich links", () => {
	const link = (url: string, text = url) => parseRobloxLink(url, text)

	assert.deepEqual(link("https://www.roblox.com/communities/2/LOL#!/about"), { kind: "group", id: 2 })
	assert.deepEqual(link("https://www.roblox.com/groups/7"), { kind: "group", id: 7 })
	assert.deepEqual(link("https://www.roblox.com/users/261/profile"), { kind: "user", id: 261 })
	assert.deepEqual(link("https://www.roblox.com/de/games/1818/Crossroads"), { kind: "place", id: 1818 })
	assert.deepEqual(link("https://www.roblox.com/catalog/1374269/Kitty-Ears"), {
		kind: "asset",
		id: 1374269,
	})
	assert.deepEqual(link("https://www.roblox.com/bundles/192/Rthro"), { kind: "bundle", id: 192 })
	// Roblox turns the http in the text into https in the link.
	assert.deepEqual(
		link(
			"https://www.roblox.com/Apocalypse-Rising-v3-3-2-place?id=1600503",
			"http://www.roblox.com/Apocalypse-Rising-v3-3-2-place?id=1600503",
		),
		{ kind: "place", id: 1600503 },
	)

	assert.equal(link("https://www.roblox.com/users/261/profile", "my profile"), null)
	assert.equal(link("https://blog.roblox.com/2011/10/post/"), null)
	assert.equal(link("https://example.com/users/1/profile"), null)
	assert.equal(link("https://www.roblox.com/home"), null)
})

test("communities sort by rank, members or name, keeping ties in order", () => {
	const list = [
		{ name: "beta", role: "Member", rank: 1, members: 50 },
		{ name: "Alpha", role: "Owner", rank: 255, members: 5 },
		{ name: "gamma", role: "Admin", rank: 254, members: 500 },
		{ name: "delta", role: "Member", rank: 1, members: 50 },
	]
	const names = (sorted: typeof list) => sorted.map((item) => item.name)

	assert.deepEqual(names(sortCommunities(list, "default")), ["beta", "Alpha", "gamma", "delta"])
	assert.deepEqual(names(sortCommunities(list, "rank")), ["Alpha", "gamma", "beta", "delta"])
	assert.deepEqual(names(sortCommunities(list, "members")), ["gamma", "beta", "delta", "Alpha"])
	assert.deepEqual(names(sortCommunities(list, "name")), ["Alpha", "beta", "delta", "gamma"])

	// Shared ones lead whichever order is picked, sorted among themselves the same way.
	const shared = list.map((item) => ({ ...item, mutual: item.name === "delta" || item.name === "gamma" }))
	assert.deepEqual(names(sortCommunities(shared, "default")), ["gamma", "delta", "beta", "Alpha"])
	assert.deepEqual(names(sortCommunities(shared, "rank")), ["gamma", "delta", "Alpha", "beta"])
	assert.deepEqual(names(sortCommunities(shared, "members")), ["gamma", "delta", "beta", "Alpha"])
	assert.deepEqual(names(sortCommunities(shared, "name")), ["delta", "gamma", "Alpha", "beta"])

	assert.equal(matchesFilter(list[1]!, "alp own"), true)
	assert.equal(matchesFilter(list[1]!, "admin"), false)
	assert.equal(matchesFilter(list[0]!, "  "), true)
})

test("the most played together game comes from its own insight", () => {
	const json = {
		userInsights: [
			{
				targetUser: 5,
				profileInsights: [{ insightCase: 8, playedTogetherInsight: { mostFrequentUniverseId: 99 } }],
			},
			{
				targetUser: "261",
				profileInsights: [
					{ insightCase: 1, mutualFriendInsight: {} },
					{ insightCase: 8, playedTogetherInsight: { mostFrequentUniverseId: "245662005" } },
				],
			},
		],
	}

	assert.equal(playedTogether(json, 261), 245662005)
	assert.equal(playedTogether(json, 7), null)
	assert.equal(
		playedTogether(
			{
				userInsights: [
					{
						targetUser: 5,
						profileInsights: [
							{ insightCase: 8, playedTogetherInsight: { mostFrequentUniverseId: null } },
						],
					},
				],
			},
			5,
		),
		null,
	)
})

test("total visits skip anything that isn't a count", () => {
	assert.equal(sumVisits([{ placeVisits: 10 }, { placeVisits: 5 }, { placeVisits: 0 }]), 15)
})
