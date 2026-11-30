import { test } from "node:test"
import assert from "node:assert/strict"
import {
	badgeRarity,
	gamePlaceId,
	isModeratedStatus,
	localePrefix,
	playabilityText,
	privateGamePath,
	privateGamePlaceId,
	statusIcon,
} from "@/features/privateGames/status"

test("the place in a game address, with or without a locale", () => {
	assert.equal(gamePlaceId("/games/458486"), 458486)
	assert.equal(gamePlaceId("/games/458486/Title-Unavailable"), 458486)
	assert.equal(gamePlaceId("/de/games/458486/Name"), 458486)
	assert.equal(gamePlaceId("/pt-br/games/1/"), 1)
	assert.equal(gamePlaceId("/zh-hans/games/1"), null, "four letter regions aren't locales")
	assert.equal(gamePlaceId("/games/"), null)
	assert.equal(gamePlaceId("/games/12abc"), null)
	assert.equal(gamePlaceId("/private-games/1"), null)
	assert.equal(gamePlaceId("/request-error?code=404"), null)
})

test("the place in a private game address", () => {
	assert.equal(privateGamePlaceId("/private-games/2249975067"), 2249975067)
	assert.equal(privateGamePlaceId("/private-games/2249975067/Parkour-Simulator"), 2249975067)
	assert.equal(privateGamePlaceId("/DE/private-games/5"), 5, "locales in any case")
	assert.equal(privateGamePlaceId("/private-games/0"), null)
	assert.equal(privateGamePlaceId("/games/5"), null)
})

test("a private game page keeps the locale it came from", () => {
	assert.equal(localePrefix("/de/games/1/Name"), "/de")
	assert.equal(localePrefix("/games/1"), "")
	assert.equal(privateGamePath(1, "/pt-br/games/1"), "/pt-br/private-games/1")
	assert.equal(privateGamePath(1), "/private-games/1")
})

test("playability statuses read as sentences", () => {
	assert.equal(playabilityText("InsufficientPermissionEditorsOnly"), "This experience is private")
	assert.equal(playabilityText("UnderReview", null), playabilityText("UnderReview"))
	assert.equal(playabilityText("UnderReview", "Roblox's own words"), "Roblox's own words")
	assert.equal(playabilityText("SomethingNew"), "This experience is unavailable")
	assert.equal(playabilityText(undefined), "This experience is unavailable")
	assert.equal(isModeratedStatus("GameUnapproved"), true)
	assert.equal(isModeratedStatus("UnderReview"), true)
	assert.equal(isModeratedStatus("InsufficientPermissionFriendsOnly"), false)
	assert.equal(statusIcon("GameUnapproved"), "icon-regular-triangle-exclamation")
	assert.equal(statusIcon("InsufficientPermissionEditorsOnly"), "icon-regular-lock-closed")
	assert.equal(statusIcon("UniverseRootPlaceIsPrivate"), "icon-regular-lock-closed")
	assert.equal(statusIcon("DeviceRestricted"), "icon-regular-circle-i")
})

test("badge rarity names follow the share of players who won it", () => {
	assert.equal(badgeRarity(0), "0.0% (Impossible)")
	assert.equal(badgeRarity(0.99), "1.0% (Impossible)", "rounded for display, named by the real share")
	assert.equal(badgeRarity(0.02), "<0.1% (Impossible)")
	assert.equal(badgeRarity(0.05), "0.1% (Impossible)")
	assert.equal(badgeRarity(1), "1.0% (Insane)")
	assert.equal(badgeRarity(12.34), "12.3% (Hard)")
	assert.equal(badgeRarity(50), "50.0% (Easy)")
	assert.equal(badgeRarity(95), "95.0% (Freebie)")
	assert.equal(badgeRarity(Number.NaN), "0.0% (Impossible)")
})
