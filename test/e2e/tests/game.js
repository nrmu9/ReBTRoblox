// @ts-check
"use strict"

/** @import { Test } from "../lib/types" */

const { fakeJoins } = require("../lib/joins")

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

/** @type {Test} */
module.exports = {
	name: "game",
	async run(t) {
		const joins = fakeJoins(t, 6516141723, JOIN)

		await t.open("/games/6516141723")
		await t.expectLoaded([
			".btr-gamedetails",
			".btr-game-main-container",
			"#btr-description-wrapper",
			"#btr-recommendations-wrapper",
			"#btr-subplaces",
			".btr-badges-container",
			".btr-compact-stats",
			".btr-bookmark-toggle",
		])
		await t.screenshot("about")

		await t.click("#tab-store")
		await t.expect([".btr-store-controls", ".btr-store-search", ".btr-dev-products .btr-dev-product"])
		await t.screenshot("store")

		await t.click("#tab-game-instances")
		await t.expect([
			".btr-server-filter",
			".btr-server-pager",
			".btr-join-smallest",
			".btr-server-performance",
		])

		await t.screenshot("servers")

		// Version rows need a server lookup. When one ran, its row must show the faked version.
		if (joins.length) {
			await t.expect(".btr-server-version")
			const version = await t.text(".btr-server-version")
			if (!version.includes(String(FAKE_VERSION))) {
				t.fail(`a server card shows "${version}", not the faked version ${FAKE_VERSION}`)
			}

			// Every faked server runs this version, so the first twelve fill the page.
			await t.page.waitForFunction(
				(version) => document.querySelector(`.btr-version-filter option[value="${version}"]`),
				{},
				FAKE_VERSION,
			)
			await t.page.evaluate((version) => {
				const select = /** @type {HTMLSelectElement} */ (
					document.querySelector(".btr-version-filter select")
				)
				select.value = String(version)
				select.dispatchEvent(new Event("change", { bubbles: true }))
			}, FAKE_VERSION)
			await t.page.waitForFunction(() =>
				document
					.querySelector(".btr-server-scan-text")
					?.textContent?.startsWith("Checked 12 servers"),
			)
		}
	},
}
