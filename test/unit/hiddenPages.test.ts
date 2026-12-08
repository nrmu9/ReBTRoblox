import { test } from "node:test"
import assert from "node:assert/strict"
import PAGES from "@/runtime/pages.json"
import { manifestCovers } from "@/runtime/pathPattern"
import {
	bannedProfilePath,
	catalogItem,
	hiddenItem,
	hiddenItemPath,
	isErrorPage,
	isMarketplaceRoot,
	profileUserId,
	redirectTarget,
} from "@/features/hiddenPages/paths"
import {
	assetTypeName,
	elsewhereUrl,
	parseAssetDetails,
	parseBadges,
	parseBannedUser,
	parseDevelopAsset,
	parseGames,
	parseGroups,
} from "@/features/hiddenPages/parse"
import { list } from "@/api/check"
import { readListedGame } from "@/api/endpoints/games"
import { readBadge } from "@/api/endpoints/badges"
import { endpointOf, loadEndpoints } from "@/api"
import { toAssetId, toBundleId } from "@/api/ids"

await loadEndpoints()

const readDevelopAsset = (json: unknown) => parseDevelopAsset(endpointOf("develop.assets").parse(json))
const readAssetDetails = (json: unknown) => parseAssetDetails(endpointOf("economy.assetDetails").parse(json))
const readBannedUser = (json: unknown) => parseBannedUser(endpointOf("users.byId").parse(json))

test("items and profiles in addresses, with or without a locale", () => {
	assert.deepEqual(catalogItem("/catalog/1028585/jacob"), { type: "Asset", id: 1028585 })
	assert.deepEqual(catalogItem("/de/bundles/61"), { type: "Bundle", id: 61 })
	assert.equal(catalogItem("/catalog"), null)
	assert.equal(catalogItem("/catalog/abc"), null)
	assert.deepEqual(hiddenItem("/hidden-bundles/61/Black-Knight"), { type: "Bundle", id: 61 })
	assert.deepEqual(hiddenItem("/pt-br/hidden-catalog/5"), { type: "Asset", id: 5 })
	assert.equal(profileUserId("/users/50770459/profile"), 50770459)
	assert.equal(profileUserId("/users/50770459/inventory"), null)
	assert.equal(isMarketplaceRoot("/catalog"), true)
	assert.equal(isMarketplaceRoot("/de/catalog/"), true)
	assert.equal(isMarketplaceRoot("/catalog/1"), false)
	assert.equal(isErrorPage("/request-error"), true)
	assert.equal(isErrorPage("/request-errors"), false)
})

test("our addresses keep the locale", () => {
	assert.equal(bannedProfilePath(18, "/de/request-error"), "/de/banned-users/18/profile")
	assert.equal(hiddenItemPath({ type: "Bundle", id: toBundleId(61) }, "/catalog"), "/hidden-bundles/61")
	assert.equal(hiddenItemPath({ type: "Asset", id: toAssetId(5) }, "/fr/catalog"), "/fr/hidden-catalog/5")
})

test("only the redirects Roblox makes for hidden pages are noted", () => {
	assert.deepEqual(redirectTarget("/users/18/profile", "/request-error"), { kind: "user", id: 18 })
	assert.equal(redirectTarget("/users/18/profile", "/users/18/profile/"), null)
	assert.deepEqual(redirectTarget("/catalog/1028585", "/catalog"), {
		kind: "item",
		item: { type: "Asset", id: 1028585 },
	})
	assert.equal(redirectTarget("/catalog/1028585", "/catalog/1028585/Name"), null, "adding the name")
	assert.equal(redirectTarget("/games/1", "/request-error"), null)
})

test("the new pages' stylesheets reach exactly their addresses", () => {
	const pages = PAGES as Record<string, { matches: string[]; paths?: string[] }>

	for (const [path, name] of [
		["/hidden-catalog/1028585/jacob", "hiddenitem"],
		["/hidden-bundles/61", "hiddenitem"],
		["/banned-users/18/profile", "bannedprofile"],
	] as const) {
		for (const [other, page] of Object.entries(pages)) {
			const routed = page.matches.some((pattern) => new RegExp(pattern, "i").test(path))
			assert.equal(routed, other === name, `${path} routes to ${other}`)
			if (page.paths) {
				assert.equal(manifestCovers(page, path), other === name, `${path} manifest ${other}`)
			}
		}
	}
})

test("a moderated asset is described by the develop API", () => {
	const info = readDevelopAsset({
		data: [
			{
				id: 1028585,
				typeId: 2,
				name: "jacob halloween.JPG",
				description: "Shirt",
				creator: { type: "User", typeId: 1, targetId: 23102 },
				created: "2007-05-30T05:40:17.26Z",
				updated: "2007-05-30T05:40:17.26Z",
				isModerated: true,
			},
		],
	})

	assert.equal(info?.name, "jacob halloween.JPG")
	assert.equal(info?.moderated, true)
	assert.equal(info?.assetTypeId, 2)
	assert.deepEqual(info?.creator, { type: "User", id: 23102, name: "", hasVerifiedBadge: false })
	assert.equal(readDevelopAsset({ data: [] }), null)
})

test("economy details of an asset", () => {
	const info = readAssetDetails({
		AssetId: 5,
		Name: "Cap",
		AssetTypeId: 8,
		PriceInRobux: 90,
		IsForSale: true,
		IsLimitedUnique: true,
		Creator: { CreatorTargetId: 7, CreatorType: "Group", Name: "Studio", HasVerifiedBadge: true },
	})

	assert.equal(info?.price, 90)
	assert.equal(info?.limited, "Limited U")
	assert.deepEqual(info?.creator, { type: "Group", id: 7, name: "Studio", hasVerifiedBadge: true })
	assert.equal(readAssetDetails({ errors: [] }), null)
})

test("asset type names and where other types belong", () => {
	assert.equal(assetTypeName(2), "T-Shirt")
	assert.equal(assetTypeName(41), "Hair Accessory")
	assert.equal(assetTypeName(null), null)
	assert.equal(elsewhereUrl(5, 8), null)
	assert.equal(elsewhereUrl(5, 9), "https://www.roblox.com/games/5")
	assert.equal(elsewhereUrl(5, 13), "https://create.roblox.com/store/asset/5")
	assert.equal(elsewhereUrl(5, null), null)
})

test("what a banned account still shows", () => {
	assert.deepEqual(
		readBannedUser({
			id: 50770459,
			name: "c00lkidd",
			displayName: "",
			description: "Current project",
			created: "2013-11-02T22:00:00Z",
			isBanned: true,
		}),
		{
			id: 50770459,
			name: "c00lkidd",
			displayName: "c00lkidd",
			description: "Current project",
			created: Date.parse("2013-11-02T22:00:00Z"),
			isBanned: true,
		},
	)
	assert.equal(readBannedUser({ errors: [] }), null)
	assert.equal(readBannedUser({ id: 5, name: "" }), null)

	assert.deepEqual(parseBadges(list(readBadge)([{ id: 1, name: "Won" }, { id: 2 }]) ?? []), [
		{ id: 1, name: "Won", path: "/badges/1", lines: [] },
	])
	assert.deepEqual(
		parseGroups(
			endpointOf("groups.rolesOf").parse({
				data: [{ group: { id: 3, name: "crimeware", memberCount: 1047 }, role: { name: "Owner" } }],
			}) ?? [],
		),
		[{ id: 3, name: "crimeware", path: "/communities/3", lines: ["1,047 Members", "Owner"] }],
	)
	assert.deepEqual(
		parseGames(
			list(readListedGame)([
				{ id: 9, name: "script testing", rootPlace: { id: 134323087 }, placeVisits: 1 },
				{ id: 10, name: "no place", rootPlace: null },
			]) ?? [],
		),
		[
			{
				card: { id: 9, name: "script testing", path: "/games/134323087", lines: ["1 Visit"] },
				visits: 1,
			},
		],
	)
})
