"use strict"

// A game page and its Store and Servers tabs.

const FAKE_VERSION = 4242

// Server details come from asking gamejoin to join, which counts as a write, so it is faked.
const JOIN = {
	status: 2,
	joinScript: {
		UdmuxEndpoints: [{ Address: "128.116.1.10" }],
		PlaceId: 6516141723,
		DataCenterId: 1,
		PlaceVersion: FAKE_VERSION,
	},
}

module.exports = {
	name: "game",
	async run(t) {
		const joins = t.fake(
			"https://gamejoin.roblox.com/v1/join-game-instance",
			{ json: JOIN },
			{ method: "POST" },
		)

		await t.open("/games/6516141723")
		await t.expectLoaded([
			".btr-gamedetails",
			".btr-game-main-container",
			"#btr-description-wrapper",
			"#btr-recommendations-wrapper",
			...t.needsOwnRequests("#btr-subplaces"),
			".btr-badges-container",
			".btr-compact-stats",
			".btr-bookmark-toggle",
		])
		await t.screenshot("about")

		await t.click("#tab-store")
		await t.expect(
			t.needsOwnRequests(
				".btr-store-controls",
				".btr-store-search",
				".btr-dev-products .btr-dev-product",
			),
		)
		await t.screenshot("store")

		await t.click("#tab-game-instances")
		await t.expect([
			".btr-server-filter",
			".btr-server-pager",
			".btr-join-smallest",
			".btr-server-performance",
		])

		await t.screenshot("servers")

		// Version rows need a server lookup; when one ran, its row must show the faked version.
		if (joins.length) {
			await t.expect(".btr-server-version")
			const version = await t.text(".btr-server-version")
			if (!version.includes(String(FAKE_VERSION))) {
				t.fail(`a server card shows "${version}", not the faked version ${FAKE_VERSION}`)
			}
		}
	},
}
