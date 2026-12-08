import { test } from "node:test"
import assert from "node:assert/strict"
import { endpointOf, loadEndpoints, type EndpointName, type ParamsOf } from "@/api"
import { endpointRequest } from "@/api/endpoint"
import { withQuery } from "@/api/request"
import { toBadgeId, toBundleId, toGroupId, toPlaceId, toUniverseId, toUserId } from "@/api/ids"

await loadEndpoints()

/** The address an endpoint asks, query included. */
const urlOf = <N extends EndpointName>(name: N, params: ParamsOf<N>): string => {
	const request = endpointRequest(name, endpointOf(name) as never, params)
	return withQuery(request.url, request.query)
}

const parse = <N extends EndpointName>(name: N, json: unknown) =>
	(endpointOf(name).parse as (json: unknown) => unknown)(json)

test("endpoints ask the same addresses the old raw requests did", () => {
	const cases: [string, string][] = [
		[
			urlOf("badges.ofUser", { userId: toUserId(156), limit: 100, sortOrder: "Desc" }),
			"https://badges.roblox.com/v1/users/156/badges?limit=100&sortOrder=Desc",
		],
		[
			urlOf("badges.ofUser", { userId: toUserId(156), limit: 100, sortOrder: "Desc", cursor: "" }),
			"https://badges.roblox.com/v1/users/156/badges?limit=100&sortOrder=Desc&cursor=",
		],
		[
			urlOf("badges.ofUniverse", {
				universeId: toUniverseId(7),
				limit: 100,
				sortOrder: "Asc",
				languageCode: "en_us",
				cursor: "c",
			}),
			"https://badges.roblox.com/v1/universes/7/badges?languageCode=en_us&limit=100&sortOrder=Asc&cursor=c",
		],
		[
			urlOf("badges.awardedDates", { userId: toUserId(1), badgeIds: [toBadgeId(2), toBadgeId(3)] }),
			"https://badges.roblox.com/v1/users/1/badges/awarded-dates?badgeIds=2%2C3",
		],
		[
			urlOf("games.ofGroup", { groupId: toGroupId(5), list: "games", accessFilter: 2, limit: 50 }),
			"https://games.roblox.com/v2/groups/5/games?accessFilter=2&limit=50&sortOrder=Desc",
		],
		[
			urlOf("games.ofUser", { userId: toUserId(156), limit: 50, cursor: "" }),
			"https://games.roblox.com/v2/users/156/games?limit=50&cursor=",
		],
		[
			urlOf("games.servers", {
				placeId: toPlaceId(9),
				sortOrder: "Desc",
				excludeFullGames: true,
				limit: 100,
				cursor: "",
			}),
			"https://games.roblox.com/v1/games/9/servers/Public?sortOrder=Desc&excludeFullGames=true&limit=100&cursor=",
		],
		[
			urlOf("games.privateServers", { placeId: toPlaceId(9), limit: 100 }),
			"https://games.roblox.com/v1/games/9/private-servers?limit=100&sortOrder=Desc&excludeFullGames=false",
		],
		[
			urlOf("inventory.isOwned", { userId: toUserId(1), itemType: 0, id: 2 }),
			"https://inventory.roblox.com/v1/users/1/items/0/2/is-owned",
		],
		[
			urlOf("inventory.assets", {
				userId: toUserId(1),
				assetTypes: ["Hat", "Shirt"],
				limit: 10,
				cursor: "",
			}),
			"https://inventory.roblox.com/v2/users/1/inventory?assetTypes=Hat%2CShirt&sortOrder=Desc&limit=10&cursor=",
		],
		[
			urlOf("avatar.inventory", { sort: "recentAdded", pageLimit: 120 }),
			"https://avatar.roblox.com/v1/avatar-inventory?sortOption=recentAdded&pageLimit=120",
		],
		[
			urlOf("avatar.outfits", { userId: toUserId(1), perPage: 50, cursor: "t" }),
			"https://avatar.roblox.com/v2/avatar/users/1/outfits?outfitType=1&page=1&itemsPerPage=50&isEditable=true&paginationToken=t",
		],
		[
			urlOf("catalog.bundles", { bundleIds: [toBundleId(1), toBundleId(2)] }),
			"https://catalog.roblox.com/v1/bundles/details?bundleIds=1&bundleIds=2",
		],
		[
			urlOf("catalog.item", { itemType: "Asset", id: 3 }),
			"https://catalog.roblox.com/v1/catalog/items/3/details?itemType=Asset",
		],
		[
			urlOf("store.storeProducts", { universeId: toUniverseId(4) }),
			"https://apis.roblox.com/experience-store/v1/universes/4/store?cursor=&limit=200",
		],
		[
			urlOf("store.passes", { universeId: toUniverseId(4), pageSize: 100 }),
			"https://apis.roblox.com/game-passes/v1/universes/4/game-passes?pageSize=100&passView=Full",
		],
		[
			urlOf("economy.transactions", { owner: "groups", id: toGroupId(8), transactionType: "Sale" }),
			"https://economy.roblox.com/v2/groups/8/transactions?limit=100&transactionType=Sale",
		],
		[
			urlOf("transactions.list", {
				userId: toUserId(1),
				transactionType: "Purchase",
				limit: 100,
				cursor: "x",
			}),
			"https://apis.roblox.com/transaction-records/v1/users/1/transactions?limit=100&transactionType=Purchase&itemPricingType=PaidAndLimited&cursor=x",
		],
		[
			urlOf("messages.page", { pageNumber: 2 }),
			"https://privatemessages.roblox.com/v1/messages?pageSize=20&messageTab=Inbox&pageNumber=2",
		],
		[
			urlOf("assets.locate", { query: "id=5", browserAssetRequest: true }),
			"https://assetdelivery.roblox.com/v2/asset/?id=5",
		],
	]

	for (const [actual, expected] of cases) {
		assert.equal(actual, expected)
	}
})

test("asset lookups send the format and browser headers only when asked", () => {
	const headers = (params: ParamsOf<"assets.locate">) =>
		endpointRequest("assets.locate", endpointOf("assets.locate"), params).headers

	assert.deepEqual(headers({ query: "id=1" }), {})
	assert.deepEqual(headers({ query: "id=1", format: "avatar_meshpart_head", browserAssetRequest: true }), {
		"Roblox-AssetFormat": "avatar_meshpart_head",
		"Roblox-Browser-Asset-Request": "true",
	})
})

test("paged lists read their items and next cursor, keeping only items with an id", () => {
	const badges = endpointOf("badges.ofUser").parse({
		data: [{ id: 1, name: "Won" }, { name: "no id" }],
		nextPageCursor: "n",
	})
	assert.deepEqual(
		badges?.items.map((badge) => [badge.id, badge.name]),
		[[1, "Won"]],
	)
	assert.equal(badges?.next, "n")
	assert.deepEqual(parse("games.ofGroup", { data: [], nextPageCursor: null }), { items: [], next: "" })
	assert.equal(parse("games.ofUser", { errors: [{ code: 0 }] }), null)
	assert.deepEqual(parse("store.passes", { gamePasses: [{ id: 3 }, { id: "4" }], nextPageToken: "t" }), {
		items: [
			{
				id: 3,
				name: "",
				displayName: "",
				price: null,
				userBasePriceInRobux: null,
				priceDiscountDetails: [],
				isForSale: false,
				isOwned: false,
				displayIconImageAssetId: null,
			},
		],
		next: "t",
	})
	assert.deepEqual(
		parse("inventory.assets", { data: [{ assetId: 5 }, { assetId: 0 }], nextPageCursor: "" }),
		{ items: [{ assetId: 5 }], next: "" },
	)
	assert.deepEqual(
		parse("avatar.inventory", {
			avatarInventoryItems: [{ itemId: 1, itemCategory: { itemType: 1 } }, { itemId: 2 }],
			nextPageToken: "x",
		}),
		{
			items: [
				{
					itemId: 1,
					itemName: "",
					itemCategory: { itemType: 1, itemSubType: null },
					acquisitionTime: null,
					lastEquipTime: null,
					outfitDetail: null,
				},
			],
			next: "x",
		},
	)
})

test("single answers are checked before anything reads them", () => {
	assert.deepEqual(
		parse("badges.awardedDates", {
			data: [{ badgeId: 2, awardedDate: "2026-01-01T00:00:00Z" }, { badgeId: "x" }],
		}),
		[{ badgeId: 2, awardedDate: "2026-01-01T00:00:00Z" }],
	)
	assert.deepEqual(
		parse("badges.details", {
			id: 4,
			name: "Won",
			created: "a",
			updated: "b",
			statistics: { awardedCount: 12 },
		}),
		{
			id: 4,
			name: "Won",
			created: "a",
			updated: "b",
			awardedCount: 12,
			wonYesterday: null,
			winRate: null,
		},
	)
	assert.equal(parse("inventory.isOwned", false), false)
	assert.equal(parse("inventory.isOwned", "yes"), null)
	assert.equal(parse("inventory.canView", { canView: true }), true)
	assert.deepEqual(parse("avatar.wearing", { assetIds: [1, -2, "3", 4] }), [1, 4])
	assert.deepEqual(parse("economy.currency", { robux: 25 }), { robux: 25 })
	assert.equal(parse("economy.currency", { robux: "25" }), null)
	assert.equal(parse("economy.assetDetails", { TargetId: 0, AssetId: 6516141723 })?.constructor, Object)
	assert.equal(parse("economy.assetDetails", { errors: [] }), null)
	assert.equal(parse("store.passInfo", { TargetId: 0 }), null)
	assert.equal(endpointOf("catalog.item").parse({ id: 4, owned: true })?.owned, true)
	assert.equal(parse("events.going", { counters: { going: 31 } }), 31)
	assert.equal(parse("premium.isMember", true), true)
	assert.equal(parse("messages.unreadCount", { count: 3 }), 3)
	assert.deepEqual(parse("groups.byIds", { data: [{ id: 7, name: "crimeware", created: "c" }] }), [
		{ id: 7, name: "crimeware", created: "c", hasVerifiedBadge: false },
	])
	assert.equal(parse("groups.details", { id: 7 }), null, "a community without a name")
	assert.deepEqual(
		parse("games.playability", [
			{ universeId: 1, isPlayable: false, playabilityStatus: "GuestProhibited" },
		]),
		[
			{
				universeId: 1,
				isPlayable: false,
				playabilityStatus: "GuestProhibited",
				unplayableDisplayText: null,
			},
		],
	)
	assert.deepEqual(
		parse("profiles.idVerification", { data: [{ userId: 1, isVerified: true }, { userId: 2 }] }),
		[{ userId: 1, isVerified: true }],
	)
	assert.equal(parse("assets.locate", { errors: [] }), null)
	assert.equal(parse("chat.voiceSettings", { isVoiceEnabled: "yes" }), null)
})

test("searches and conversations come back in their own shapes", () => {
	assert.deepEqual(
		parse("search.omni", {
			searchResults: [
				{
					contentGroupType: "Game",
					contents: [
						{ universeId: 1, rootPlaceId: 2, name: "Game", playerCount: 5 },
						{ universeId: 3 },
						2,
					],
				},
				"bad",
			],
		}),
		[
			{
				contentGroupType: "Game",
				contents: [
					{
						universeId: 1,
						rootPlaceId: 2,
						name: "Game",
						isSponsored: false,
						canonicalUrlPath: "",
						playerCount: 5,
						totalUpVotes: 0,
						totalDownVotes: 0,
					},
				],
			},
		],
	)
	assert.deepEqual(
		parse("chat.messages", {
			messages: [{ id: "m1", content: "hi", sender_user_id: 1, created_at: "t", type: "user" }],
			next_cursor: "n",
		}),
		{
			messages: [
				{
					id: "m1",
					content: "hi",
					sender_user_id: 1,
					created_at: "t",
					type: "user",
					is_deleted: false,
				},
			],
			next: "n",
		},
	)
	assert.deepEqual(
		parse("thumbnails.gameThumbnails", {
			data: [{ universeId: 3, thumbnails: [{ targetId: 9, state: "Completed", imageUrl: "u" }] }],
		}),
		[{ universeId: 3, thumbnails: [{ targetId: 9, state: "Completed", imageUrl: "u" }] }],
	)
})

test("endpoint names and their params are typed", () => {
	// @ts-expect-error a typo in a name fails
	assert.throws(() => urlOf("badges.ofUsr", {}))
	// @ts-expect-error a missing param fails
	urlOf("badges.ofUser", { userId: 1, limit: 10 })
	// @ts-expect-error a sort order Roblox doesn't take fails
	urlOf("badges.ofUser", { userId: 1, limit: 10, sortOrder: "Descending" })
	// @ts-expect-error an access filter Roblox doesn't have fails
	urlOf("games.ofGroup", { groupId: 1, accessFilter: 3, limit: 50 })
})
