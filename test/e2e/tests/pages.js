// @ts-check
"use strict"

// One test per page: it loads, ReBTRoblox's main parts are there, and nothing logged an error.

/** @import { Test } from "../lib/types" */

// Site-wide parts every signed-in page gets.
const NAV = ["#btr-navbar-friends", "#btr-fastsearch-container", "#btr-blogfeed"]

/** @type {Test[]} */
module.exports = [
	{
		name: "home",
		async run(t) {
			await t.open("/home")
			await t.expectLoaded(NAV)
			await t.screenshot("page")
		},
	},
	{
		name: "profile",
		async run(t) {
			// Roblox's header asks for these only sometimes, so a recording can't be counted on to have them.
			t.fake("friends.roblox.com/v1/users/156/followers/count", { json: { count: 0 } })
			t.fake("friends.roblox.com/v1/users/156/followings/count", { json: { count: 0 } })

			// Has the worn items copied while Roblox's own cards still load their pictures.
			t.slow(/avatar\.roblox\.com\/v2\/avatar\/users\/156\/avatar/, 1500)
			t.slow(/rbxcdn\.com\/.*\/150\/150\/Hat\//, 3000)

			await t.open("/users/156/profile")
			await t.expectLoaded([
				".btr-profile-container",
				".btr-profile-left",
				".btr-profile-right",
				".btr-profile-about",
				".btr-profile-description",
				".btr-stats-joindate",
				".btr-stats-placevisits",
				".btr-name-history",
				".btr-profile-games",
				".btr-profile-groups",
				// Rayward finds the title by this to put its bar beside it.
				".btr-profile-groups .container-header h2",
				".btr-profile-favorites",
				".btr-profile-playerbadges",
				".btr-profile-inventory",
				".btr-wrapper-Friends",
				".btr-currently-wearing",
				".btr-wearing-groups .thumbnail-2d-container img",
			])
			await t.expect(".btr-currently-wearing .profile-carousel .item-card img:not(.loading)")
			await t.expectNone(".btr-wearing-groups img.loading")
			await t.screenshot("page")

			// The frame is a page of its own, so it loads once scrolled to.
			await t.page.$eval(".btr-profile-inventory", (el) => el.scrollIntoView())
			await t.expect("#btr-injected-inventory")

			// Rayward 3.4.0 filters by marking cards with this class, and only where the attribute is.
			const card = ".btr-profile-groups[data-btr-filterable] .btr-card-list > .card:has(a.card-link)"
			await t.expect([card], { visible: true })
			await t.page.evaluate(
				(sel) => document.querySelector(sel)?.classList.add("btr-filtered-out"),
				card,
			)
			await t.page.waitForFunction(
				(sel) => document.querySelector(sel)?.getClientRects().length === 0,
				{ timeout: 5000 },
				card,
			)

			await t.page.evaluate(
				(sel) => document.querySelectorAll(sel).forEach((el) => el.classList.add("btr-filtered-out")),
				card,
			)
			await t.expect([".btr-profile-groups .btr-card-list > .btr-section-content-off"], {
				visible: true,
			})
		},
	},
	{
		name: "transactions",
		async run(t) {
			await t.open("/transactions")
			await t.expectLoaded([
				".btr-spending",
				".btr-spending-tabs",
				".btr-spending-chart",
				".btr-spending-table",
				".btr-total-spent",
				".btr-total-earned",
			])
			await t.screenshot("page")
		},
	},
	{
		name: "catalog-item",
		async run(t) {
			let balances = 0
			t.fake(/economy\.roblox\.com\/v1\/users\/\d+\/currency/, () => {
				balances++
				return null
			})

			await t.open("/catalog/607702162")
			await t.expectLoaded([
				".btr-preview-container-itempage[data-btr-shown]",
				".btr-preview-btn",
				".btr-download-button",
				".btr-explorer-button",
				".btr-thumb-btn-container",
				".btr-item-fact",
				"#ItemPurchaseAjaxData[data-user-balance-robux]",
			])
			await t.settle()

			// Roblox's page asks several times as it loads.
			if (balances !== 1) {
				t.fail(`the item page sent ${balances} balance requests, not 1`)
			}

			await t.screenshot("page")
		},
	},
	{
		name: "catalog-item-background",
		async run(t) {
			// A blank tab in front of the test's own, as after a middle click. It loads nothing, so no recording.
			const page = (t.page = await t.newPage())
			const front = new Promise((resolve) => page.once("popup", resolve))
			await page.evaluate(() => void window.open("about:blank"))
			t.pages.push(await front)

			await t.open("/catalog/607702162")
			await t.expectLoaded()
			if ((await page.evaluate(() => document.visibilityState)) !== "hidden") {
				t.fail("the item page should load hidden")
			}

			// The preview waits until the tab shows, then starts.
			await t.sleep(2000)
			await t.expectNone(".btr-preview-container-itempage")
			await page.bringToFront()
			await t.expectLoaded([
				".btr-preview-container-itempage[data-btr-shown]",
				".btr-preview-btn",
				".btr-download-button",
				".btr-explorer-button",
				".btr-thumb-btn-container",
			])
		},
	},
	{
		name: "avatar",
		async run(t) {
			await t.open("/my/avatar")
			await t.expectLoaded([
				".btr-inventory-search",
				".btr-inventory-bar",
				".btr-color-selector",
				".btr-adjust-button",
				".btr-redraw-avatar",
			])
			await t.screenshot("page")
		},
	},
	{
		name: "community",
		async run(t) {
			await t.open("/communities/650266")
			await t.expectLoaded([
				".btr-groups-bar",
				".btr-group-created",
				".btr-groups-bulk",
				".btr-more-pill",
			])
			await t.screenshot("page")
		},
	},
	{
		name: "friends",
		async run(t) {
			await t.open("/users/friends")
			await t.expectLoaded([...NAV, ".btr-bulk-bar", ".btr-bulk-toggle"])
			await t.screenshot("page")
		},
	},
]
