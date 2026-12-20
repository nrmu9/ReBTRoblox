// @ts-check
"use strict"

// Features checked by using them, past their parts showing up.

/**
 * @import { ElementHandle, JSHandle, Page } from "puppeteer-core"
 * @import { Context } from "../lib/context"
 * @import { FakeRequest, FakeResponse, Test } from "../lib/types"
 */

const { fakeJoins } = require("../lib/joins")

/**
 * A row's link only counts if the press lands on it. The page stays put, as navigating would need recordings.
 * @param {Page} page
 */
const catchOpens = (page) =>
	page.evaluate(() => {
		/** @type {string[]} */
		const opened = (window.__btrOpened = [])
		for (const type of /** @type {const} */ (["click", "auxclick"])) {
			window.addEventListener(
				type,
				(ev) => {
					const link =
						ev.target instanceof Element
							? ev.target.closest("#btr-fastsearch-container a[href]")
							: null
					if (link instanceof HTMLAnchorElement) {
						ev.preventDefault()
						opened.push(`${ev.button} ${new URL(link.href).pathname}`)
					}
				},
				true,
			)
		}
	})

/**
 * The element a page function found, or a failed test.
 * @param {Context} t
 * @param {JSHandle<unknown>} handle
 * @param {string} what
 */
const elementOf = (t, handle, what) => {
	const element = handle.asElement()
	if (!element) {
		t.fail(`${what} isn't on the page`)
	}
	return /** @type {ElementHandle<Element>} */ (element)
}

/**
 * User 161's profile with only these entries in its menu.
 * @param {string[]} entries
 * @returns {(request: FakeRequest) => FakeResponse | null}
 */
const profileWithMenu =
	(entries) =>
	({ body }) =>
		body?.includes('"161"')
			? {
					json: {
						profileType: "User",
						profileId: "161",
						componentOrdering: ["UserProfileHeader", "Actions"],
						components: {
							UserProfileHeader: {
								userId: 161,
								isPremium: false,
								isVerified: false,
								isRobloxAdmin: false,
								counts: {
									friendsCount: 0,
									followersCount: 0,
									followingsCount: 0,
									mutualFriendsCount: 0,
									isFriendsCountEnabled: true,
									isFollowersCountEnabled: true,
									isFollowingsCountEnabled: true,
									isMutualFriendsCountEnabled: false,
								},
								names: {
									primaryName: "roblox_user_161",
									username: "roblox_user_161",
									displayName: "roblox_user_161",
								},
								school: null,
								contextualInformation: { context: "None" },
								editName: null,
								viewerRelationship: {
									friendshipStatus: "None",
									trustedFriendStatus: "NotEligible",
								},
							},
							Actions: {
								buttons: [{ type: "CannotAddFriend" }],
								contextual: [entries],
							},
						},
						onlyEssentialComponents: null,
						gracefulDegradationEnabled: false,
					},
				}
			: null

/**
 * Presses the profile's ... button. The header keeps a hidden copy for small screens.
 * @param {Context} t
 */
const openProfileMenu = async (t) => {
	await t.page.addStyleTag({ content: ".cookie-banner-bg { display: none !important; }" })

	// Roblox's menu opens on a press.
	const more = await t.page.waitForFunction(
		() =>
			[...document.querySelectorAll(".user-profile-header button[aria-haspopup]")].find(
				(button) => button instanceof HTMLElement && button.offsetParent,
			),
		{ timeout: 15000 },
	)
	await elementOf(t, more, "the header's menu button").click()
}

/**
 * Roblox's outfit pictures come back removed, so each is rebuilt. Other kinds in the batch get a stand-in.
 * @param {FakeRequest} request
 */
const removedOutfitPictures = ({ body }) => {
	let list = null

	try {
		list = JSON.parse(body ?? "null")
	} catch {
		return null
	}

	if (!Array.isArray(list) || !list.some((entry) => entry.type === "Outfit")) {
		return null
	}

	return {
		json: {
			data: list.map((entry) => ({
				requestId: entry.requestId,
				errorCode: 0,
				errorMessage: "",
				targetId: entry.targetId,
				state: entry.type === "Outfit" ? "Blocked" : "Completed",
				imageUrl: entry.type === "Outfit" ? null : "https://tr.rbxcdn.com/btr-e2e/150/150/Image/Png",
			})),
		},
	}
}

/** @type {Test[]} */
module.exports = [
	{
		// Bought, with the item's details saying owned well before the inventory lists the copy.
		name: "owned-before-inventory",
		async run(t) {
			const ITEM = 1191111625
			// The item page readies a purchase on load, which is a write.
			t.fake("apis.roblox.com/payments-gateway/v1/payment-sessions", {}, { method: "POST" })

			await t.open(`/catalog/${ITEM}`)
			await t.expectLoaded([".item-purchase-btns-container .PurchaseButton"])

			const details = await t.page.evaluate(
				(id) =>
					fetch(`https://catalog.roblox.com/v1/catalog/items/${id}/details?itemType=Asset`, {
						credentials: "include",
					}).then((res) => res.json()),
				ITEM,
			)
			// Sold by a collectible id, as most of the catalog now is, yet a regular item with one copy.
			if (
				details.owned ||
				details.itemRestrictions.length ||
				typeof details.collectibleItemId !== "string"
			) {
				t.fail("the item should be a regular one this account doesn't own, sold by collectible id")
			}

			t.fake(`catalog.roblox.com/v1/catalog/items/${ITEM}/details`, {
				json: { ...details, owned: true },
			})
			t.fake(
				`apis.roblox.com/marketplace-sales/v1/item/${details.collectibleItemId}/resellable-instances`,
				{
					json: { itemInstances: [], nextPageCursor: null, previousPageCursor: null },
				},
			)

			// Roblox's own purchase dialog needs a real payment session, so the cart's checkout stands in for it.
			// Both end in the same refresh of the item's details and copies.
			const ordered = t.fake(
				"apis.roblox.com/cloud/v2/avatar-marketplace-orders",
				{ json: {} },
				{ method: "POST" },
			)
			await t.page.evaluate((collectibleItemId) => {
				const xhr = new XMLHttpRequest()
				// Read as Roblox reads it, which is when the extension hears the answer.
				xhr.onload = () => xhr.responseText
				xhr.open("POST", "https://apis.roblox.com/cloud/v2/avatar-marketplace-orders")
				xhr.setRequestHeader("content-type", "application/json")
				xhr.send(JSON.stringify({ fulfillmentGroups: [{ lineItems: [{ collectibleItemId }] }] }))
			}, details.collectibleItemId)

			await t.expect([".item-owned", "#edit-avatar-button"])
			await t.page
				.waitForFunction(() => !document.querySelector(".item-purchase-btns-container"), {
					timeout: t.run.waitTimeout,
				})
				.catch(() => t.fail("the buy buttons stayed"))

			if (ordered.length === 0) {
				t.fail("the checkout never asked")
			}
		},
	},
	{
		// One saved outfit, so its rebuild asks for the same things in the same order every time.
		name: "outfit-rebuild",
		async run(t) {
			// Roblox asks for these only sometimes, so a recording can't count on having them.
			t.fake("friends.roblox.com/v1/users/161/followers/count", { json: { count: 0 } })
			t.fake("friends.roblox.com/v1/users/161/followings/count", { json: { count: 0 } })
			await t.open("/users/161/profile")
			await t.expectLoaded([".profile-header-buttons, .user-profile-header"])

			t.fake("thumbnails.roblox.com/v1/batch", removedOutfitPictures, { method: "POST" })
			await openProfileMenu(t)
			await t.expect(".btr-menu-outfits", { visible: true })
			await t.page.$eval(".btr-menu-outfits", (item) => /** @type {HTMLElement} */ (item).click())
			await t.expect(".btr-outfit-dialog .btr-outfit-card")

			const cards = await t.count(".btr-outfit-dialog .btr-outfit-grid > li")
			if (cards !== 1) {
				t.fail(`${cards} outfit cards, not 1`)
			}

			await t.expect(".btr-outfit-dialog .btr-outfit-rebuilt", { timeout: 25000 })

			const picture = await t.page.$eval(".btr-outfit-dialog .btr-outfit-thumb img", (img) => img.src)
			if (!picture.startsWith("data:image/webp")) {
				t.fail(`the rebuilt picture is ${picture.slice(0, 30)}…, not a webp`)
			}

			let shownProfile = profileWithMenu([])
			t.fake(
				"apis.roblox.com/profile-platform-api/v1/profiles/get",
				(request) => shownProfile(request),
				{ method: "POST" },
			)

			// Someone who blocked you has no links in their menu. Your own has nothing else.
			for (const entries of [
				["Block", "Report"],
				["ViewInventory", "ViewFavorites"],
			]) {
				const what = entries.join(" and ")
				shownProfile = profileWithMenu(entries)
				await t.open("/users/161/profile")
				await openProfileMenu(t)
				await t.expect(".btr-menu-outfits", { visible: true })

				const own = ".foundation-web-menu [role=menuitem]:not([class*=btr-])"
				const native = await t.count(own)
				if (native !== entries.length) {
					t.fail(`the menu has ${native} of Roblox's entries, not only ${what}`)
				}

				const label = await t.text(".btr-menu-outfits")
				if (label?.trim() !== "View outfits") {
					t.fail(`the outfits entry beside ${what} reads ${label}`)
				}

				await t.page.$eval(".btr-menu-outfits", (item) => /** @type {HTMLElement} */ (item).click())
				await t.expect(".btr-outfit-dialog .btr-outfit-card")
			}
		},
	},
	{
		// A hat, so there are two models to pick between and Studio's icons for several classes.
		name: "explorer",
		async run(t) {
			// The item page readies a purchase on load, which is a write.
			t.fake("apis.roblox.com/payments-gateway/v1/payment-sessions", {}, { method: "POST" })
			await t.open("/catalog/48474313")
			await t.expectLoaded([".btr-explorer-button"])

			const panel = ".btr-explorer-popover.visible"
			await t.click(".btr-explorer-button")
			await t.expect(`${panel} .btr-explorer-item`, { timeout: 25000 })

			await t.page
				.waitForFunction(
					(panel) => {
						const all = /** @type {NodeListOf<HTMLElement>} */ (
							document.querySelectorAll(`${panel} .btr-explorer-icon`)
						)
						const icons = [...all].filter((icon) => icon.offsetParent)
						return (
							icons.length > 0 &&
							icons.every((icon) =>
								icon.style.backgroundImage.startsWith('url("data:image/png'),
							)
						)
					},
					{ timeout: 25000 },
					panel,
				)
				.catch(() => t.fail("the rows never got Studio's icons"))

			await t.page.$$eval(`${panel} .btr-explorer-item`, (items) =>
				/** @type {HTMLElement | undefined} */ (items[1])?.click(),
			)
			await t.expect(`${panel} .btr-properties-header`, { visible: true })
			const header = await t.text(`${panel} .btr-properties-header`)
			if (!header.includes('"Handle"')) {
				t.fail(`the properties are for ${header}, not the Handle`)
			}

			/**
			 * Studio's keys: Left closes then climbs, Right goes down then opens, Down moves on.
			 * @param {import("puppeteer-core").KeyInput} key
			 * @param {string} name
			 */
			const after = async (key, name) => {
				await t.page.keyboard.press(key)
				const shown = await t.text(`${panel} .btr-properties-header`)
				if (!shown.includes(`"${name}"`)) {
					t.fail(`after ${key} the properties are for ${shown}, not ${name}`)
				}
			}

			await t.page.focus(`${panel} .btr-explorer-list`)
			await after("ArrowLeft", "Handle")
			await after("ArrowLeft", "Robloxclassicred")
			await after("ArrowRight", "Handle")
			await after("ArrowRight", "Handle")
			await after("ArrowDown", "HatAttachment")
			await after("Home", "Robloxclassicred")
			await after("End", "HatAttachment")

			const focused = () =>
				t.page.evaluate(() =>
					[...(document.activeElement?.classList ?? [])]
						.filter((name) => name.startsWith("btr-"))
						.join(" "),
				)
			const rowMenu = () =>
				t.page.$$eval(".btr-explorer-row-menu [role=menuitem]", (items) =>
					items.map((item) => item.textContent.trim()).join(","),
				)

			// Shift+F10 opens the row's menu from the keyboard. Escape closes it alone.
			await t.page.keyboard.down("Shift")
			await t.page.keyboard.press("F10")
			await t.page.keyboard.up("Shift")
			await t.page
				.waitForSelector(".btr-explorer-row-menu", { visible: true, timeout: t.run.waitTimeout })
				.catch(() => t.fail("Shift+F10 opened no menu"))
			if ((await rowMenu()) !== "Copy name,Copy path") {
				t.fail(`the row menu lists ${await rowMenu()}`)
			}
			await t.page.keyboard.press("Escape")
			// It fades out before it goes.
			await t.page
				.waitForFunction(() => !document.querySelector(".btr-explorer-row-menu"), {
					timeout: t.run.waitTimeout,
				})
				.catch(() => t.fail("Escape didn't close the row menu"))
			if (!(await t.count(panel))) {
				t.fail("Escape in the row menu closed the Explorer too")
			}

			// A right click opens it at the pointer. Copy path is the Luau path from the root.
			if (t.browserName === "chrome") {
				await t.page
					.browserContext()
					.overridePermissions("https://www.roblox.com", [
						"clipboard-read",
						"clipboard-sanitized-write",
					])
			}
			const row = await t.page.evaluateHandle(
				(panel) =>
					[...document.querySelectorAll(`${panel} .btr-explorer-item`)].find(
						(item) => item.textContent.trim() === "HatAttachment",
					),
				panel,
			)
			await elementOf(t, row, "the HatAttachment row").click({ button: "right" })
			await t.page
				.waitForSelector(".btr-explorer-row-menu", { visible: true, timeout: t.run.waitTimeout })
				.catch(() => t.fail("a right click opened no menu"))
			await t.page.$$eval(".btr-explorer-row-menu [role=menuitem]", (items) => {
				const item = /** @type {HTMLElement[]} */ (items).find(
					(item) => item.textContent.trim() === "Copy path",
				)
				if (!item) {
					throw new Error("the row menu has no Copy path")
				}
				item.click()
			})
			if (t.browserName === "chrome") {
				const copied = await t.page.evaluate(() => navigator.clipboard.readText())
				if (copied !== "Robloxclassicred.Handle.HatAttachment") {
					t.fail(`Copy path copied ${JSON.stringify(copied)}`)
				}
			}

			// Collapse all and Expand all take the whole branch. Rows are counted from the list's height.
			const rows = () =>
				t.page.$eval(`${panel} .btr-explorer-inner-list`, (list) =>
					Math.round((parseFloat(/** @type {HTMLElement} */ (list).style.height) - 4) / 24),
				)
			/**
			 * @param {string} label
			 * @param {number} want
			 */
			const branch = async (label, want) => {
				await t.page.waitForFunction(() => !document.querySelector(".btr-explorer-row-menu"), {
					timeout: t.run.waitTimeout,
				})
				const root = await t.page.evaluateHandle(
					(panel) =>
						[...document.querySelectorAll(`${panel} .btr-explorer-item`)].find(
							(item) => item.textContent.trim() === "Robloxclassicred",
						),
					panel,
				)
				await elementOf(t, root, "the root row").click({ button: "right" })
				await t.expect(".btr-explorer-row-menu", { visible: true })
				await t.page.$$eval(
					".btr-explorer-row-menu [role=menuitem]",
					(items, label) => {
						const item = /** @type {HTMLElement[]} */ (items).find(
							(item) => item.textContent.trim() === label,
						)
						if (!item) {
							throw new Error(`the row menu has no ${label}`)
						}
						item.click()
					},
					label,
				)
				// The list resizes on the next frame, which a busy machine puts off.
				for (let tries = 0; tries < 30 && (await rows()) !== want; tries++) {
					await t.sleep(100)
				}
				return rows()
			}
			const all = await rows()
			const collapsed = await branch("Collapse all", 1)
			const expanded = await branch("Expand all", all)
			if (collapsed !== 1 || expanded !== all || all < 3) {
				t.fail(`rows: ${all}, then ${collapsed} collapsed and ${expanded} expanded`)
			}

			// Ctrl+F and / jump to the filter. × and Escape clear it, and a second Escape closes.
			const clearShown = () =>
				t.page.$eval(
					`${panel} .btr-explorer-filter-clear`,
					(button) => !!(/** @type {HTMLElement} */ (button).offsetParent),
				)
			await t.page.focus(`${panel} .btr-explorer-list`)
			await t.page.keyboard.down("Control")
			await t.page.keyboard.press("f")
			await t.page.keyboard.up("Control")
			if (!(await focused()).includes("btr-explorer-filter-input")) {
				t.fail(`Ctrl+F focused ${await focused()}, not the filter`)
			}
			await t.page.focus(`${panel} .btr-explorer-list`)
			await t.page.keyboard.press("/")
			if (!(await focused()).includes("btr-explorer-filter-input")) {
				t.fail(`/ focused ${await focused()}, not the filter`)
			}
			if (await clearShown()) {
				t.fail("× shows with nothing typed")
			}
			await t.page.keyboard.type("attach")
			// The spinner stands in for it while the filter runs.
			await t.page
				.waitForFunction(
					(panel) =>
						!!(
							/** @type {HTMLElement | null} */ (
								document.querySelector(`${panel} .btr-explorer-filter-clear`)
							)?.offsetParent
						),
					{ timeout: t.run.waitTimeout },
					panel,
				)
				.catch(() => t.fail("× doesn't show once typed"))
			await t.click(`${panel} .btr-explorer-filter-clear`)
			const filter = () =>
				t.page.$eval(
					`${panel} .btr-explorer-filter-input`,
					(input) => /** @type {HTMLInputElement} */ (input).value,
				)
			if ((await filter()) !== "" || (await clearShown())) {
				t.fail("× didn't clear the filter")
			}
			await t.page.focus(`${panel} .btr-explorer-filter-input`)
			await t.page.keyboard.type("attach")
			await t.page.keyboard.press("Escape")
			if ((await filter()) !== "" || !(await t.count(panel))) {
				t.fail("the first Escape didn't just clear the filter")
			}
			await t.page.keyboard.press("Escape")
			await t.sleep(200)
			if ((await t.count(panel)) || !(await focused()).includes("btr-explorer-button")) {
				t.fail(`the second Escape left the Explorer open or focus on ${await focused()}`)
			}
			await t.click(".btr-explorer-button")
			await t.expect(`${panel} .btr-explorer-item`)

			// It shows once the second model has loaded.
			await t.expect(`${panel} .btr-explorer-models`, { visible: true })
			await t.click(`${panel} .btr-explorer-models`)
			await t.expect(".btr-explorer-model-menu [role=menuitemcheckbox]", { visible: true })
			const models = await t.page.$$eval(".btr-explorer-model-menu [role=menuitemcheckbox]", (items) =>
				items.map(
					(item) =>
						`${item.textContent.trim()}${item.getAttribute("aria-checked") === "true" ? "*" : ""}`,
				),
			)
			if (models.join(",") !== "MeshPart*,SpecialMesh") {
				t.fail(`the models menu lists ${models.join(", ")}`)
			}

			await t.page.$$eval(".btr-explorer-model-menu [role=menuitemcheckbox]", (items) =>
				/** @type {HTMLElement | undefined} */ (items[1])?.click(),
			)
			await t.page
				.waitForFunction(
					(panel) =>
						document.querySelector(`${panel} .btr-explorer-models`)?.textContent.trim() ===
						"SpecialMesh",
					{ timeout: t.run.waitTimeout },
					panel,
				)
				.catch(() => t.fail("picking SpecialMesh didn't switch the model"))
			await t.expect(`${panel} .btr-explorer-item`)
		},
	},
	{
		// Roblox's own account has more experiences than one page holds.
		name: "profile-pager",
		async run(t) {
			// Roblox's header asks for these only sometimes, so a recording can't be counted on to have them.
			t.fake("friends.roblox.com/v1/users/261/followers/count", { json: { count: 0 } })
			t.fake("friends.roblox.com/v1/users/261/followings/count", { json: { count: 0 } })
			await t.open("/users/261/profile")
			await t.expectLoaded([".btr-profile-games"])

			await t.page.addStyleTag({ content: ".cookie-banner-bg { display: none !important; }" })
			const section = ".btr-profile-games"
			const nav = `${section} .btr-page-nav`
			await t.expect(`${nav} .btr-pager-box input`, { visible: true, timeout: 25000 })

			const state = () =>
				t.page.$eval(section, (games) => {
					const items = /** @type {NodeListOf<HTMLElement>} */ (games.querySelectorAll(".btr-game"))
					return {
						box: /** @type {HTMLInputElement | null} */ (
							games.querySelector(".btr-pager-box input")
						)?.value,
						total: Number(games.querySelector(".btr-pager-total")?.textContent),
						shown: [...items]
							.map((item, index) => (item.style.display === "none" ? -1 : index))
							.filter((index) => index >= 0),
						selected: [...items].findIndex((item) => item.classList.contains("selected")),
					}
				})

			/**
			 * @param {number} page
			 * @param {string} how
			 */
			const expectPage = async (page, how) => {
				const now = await state()
				const first = (page - 1) * 5
				if (now.box !== String(page) || now.shown[0] !== first || now.selected !== first) {
					t.fail(`after ${how} the pager shows ${JSON.stringify(now)}, not page ${page}`)
				}
				return now
			}

			const start = await expectPage(1, "loading")
			if (start.total < 3 || start.shown.length !== 5) {
				t.fail(`${start.total} pages with ${start.shown.length} shown; the test wants 3 full ones`)
				return
			}

			const prev = `${nav} button[aria-label="Previous page"]`
			const next = `${nav} button[aria-label="Next page"]`
			/** @param {string} selector */
			const disabled = (selector) =>
				t.page.$eval(selector, (button) => /** @type {HTMLButtonElement} */ (button).disabled)
			if (!(await disabled(prev))) {
				t.fail("Previous is enabled on the first page")
			}

			await t.click(next)
			await expectPage(2, "Next")
			await t.click(prev)
			await expectPage(1, "Previous")

			/** @param {string} text */
			const type = async (text) => {
				await t.page.click(`${nav} .btr-pager-box input`, { count: 3 })
				await t.page.keyboard.type(text)
				await t.page.keyboard.press("Enter")
			}

			await type("3")
			await expectPage(3, "typing 3")

			await type("999")
			await expectPage(start.total, "typing 999")
			if (!(await disabled(next))) {
				t.fail("Next is enabled on the last page")
			}

			await type("x")
			await expectPage(start.total, "typing x")
		},
	},
	{
		name: "quick-search-press",
		async run(t) {
			await t.open("/home")
			await t.expectLoaded(["#btr-fastsearch-container"])

			// Roblox's header can re-render while it still loads, closing its dropdown under a focused input.
			await t.settle()

			// Games and items come in while the button is held down, which redraws the rows.
			t.slow("/search-api/omni-search", 2000)
			t.slow("/v2/search/items/details", 2000)
			await catchOpens(t.page)
			// A fresh profile gets Roblox's cookie banner over the page.
			await t.page.addStyleTag({ content: ".cookie-banner-bg { display: none !important; }" })

			/**
			 * @param {string} name
			 * @param {number} userId
			 * @param {"left" | "middle"} button
			 */
			const press = async (name, userId, button) => {
				const input = await t.page.$("#navbar-universal-search input, .navbar-search input")
				if (!input) {
					return t.fail("Roblox's search box isn't on the page")
				}
				await input.click()
				// Starts from an empty, closed menu. A press on a row can leave Roblox's menu closed under text it
				// doesn't reopen for.
				await t.page.keyboard.press("Escape")
				// At once, so Roblox asks for suggestions once and not for every part typed. WebDriver BiDi's
				// sendCharacter takes a single character, so the name goes in as one edit instead.
				await input.evaluate((_el, text) => document.execCommand("insertText", false, text), name)

				const row = `#btr-fastsearch-container [data-key="user:${userId}"]`
				// Measured in one go: rows redraw as results come in, so a found row may be gone a moment later.
				const box = await t.page
					.waitForFunction(
						(row) => {
							const rect = document.querySelector(row)?.getBoundingClientRect()
							return rect?.width
								? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
								: null
						},
						{ timeout: t.run.waitTimeout },
						row,
					)
					.then((found) => found.jsonValue())
					.catch(() => null)
				if (!box) {
					return t.fail(`not found on /home:\n      ${row}`)
				}

				await t.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
				await t.page.mouse.down({ button })
				await t.sleep(3000)
				await t.page.mouse.up({ button })
				await t.sleep(300)

				const opened = await t.page.evaluate(() => window.__btrOpened?.splice(0) ?? [])
				const wanted = `${button === "middle" ? 1 : 0} /users/${userId}/profile`
				if (!opened.includes(wanted)) {
					t.fail(`a ${button} press on ${name}'s row opened ${opened.join(", ") || "nothing"}`)
				}

				// What came in meanwhile shows once the button is up.
				await t.expect('#btr-fastsearch-container [data-key^="game:"]')
			}

			// A middle press leaves the page open for the next search. A left one would have left it.
			await press("builderman", 156, "middle")
			await press("Roblox", 1, "left")
		},
	},
	{
		name: "rich-links",
		async run(t) {
			const LINKS = /** @type {const} */ ([
				"https://www.roblox.com/users/156/profile",
				"https://www.roblox.com/communities/7/Roblox",
				"https://www.roblox.com/games/920587237/Adopt-Me",
				"https://www.roblox.com/catalog/1191111625/Beast-Mode-Bandana",
				"https://www.roblox.com/bundles/192/Robloxian-2-0",
			])

			/**
			 * Links as Roblox makes them from a description's text. Resolves with what each shows a task later.
			 * @param {readonly string[]} links
			 * @returns {Promise<[string, string][]>}
			 */
			const addLinks = async (links) => {
				const box = document.createElement("div")
				box.id = "btr-test-links"
				for (const href of links) {
					const link = document.createElement("a")
					link.className = "text-link"
					link.href = href
					link.textContent = href
					box.append(link, " ")
				}
				document.body.prepend(box)
				await new Promise((done) => setTimeout(done))
				return [...box.querySelectorAll("a")].map((link) => [
					link.href,
					link.querySelector(".btr-rich-link-name")?.textContent.trim() ?? "",
				])
			}

			// Shedletsky's bio links to a community. Our profile layout links its bio itself.
			// Roblox asks for these counts only sometimes, so a recording can't be counted on to have them.
			t.fake("friends.roblox.com/v1/users/261/followers/count", { json: { count: 0 } })
			t.fake("friends.roblox.com/v1/users/261/followings/count", { json: { count: 0 } })
			await t.open("/users/261/profile")
			await t.expectLoaded([".btr-profile-description-content"])

			const BIO_LINK = '.btr-profile-description-content a[href*="/communities/2"] .btr-rich-link-name'
			await t.expect(BIO_LINK)
			if (!(await t.text(BIO_LINK))) {
				t.fail("the bio's community link became a chip without a name")
			}

			// Kept in the extension's storage, which only Chrome's service worker reaches from here.
			const storage = t.run.browserName === "chrome" ? t.run.extensionStorage() : null
			const KEPT = "localValues.richLinks"

			await storage?.remove(KEPT)
			await t.open("/transactions")
			await t.expectLoaded()
			await t.page.evaluate(addLinks, LINKS)

			await t.page
				.waitForFunction(
					() =>
						[...document.querySelectorAll("#btr-test-links a")].every(
							(link) =>
								link.querySelector(".btr-rich-link-name")?.textContent.trim() &&
								link.querySelector(".btr-rich-link-icon[src]:not([hidden])"),
						),
					{ timeout: t.run.waitTimeout, signal: t.signal },
				)
				.catch(async () => {
					const shown = await t.page.$$eval("#btr-test-links a", (links) =>
						links.map(
							(link) =>
								`${link.href} -> ${link.querySelector(".btr-rich-link")?.outerHTML ?? "plain"}`,
						),
					)
					t.fail(`not every link became a chip with an icon:\n      ${shown.join("\n      ")}`)
				})

			const USER = '#btr-test-links a[href*="/users/156/"] .btr-rich-link-name'
			const realName = await t.text(USER)

			if (!storage) {
				return
			}

			// Once all five are kept and saved, one is aged and given a name it has since lost.
			const keptLinks = async () => {
				// src/platform/localValues.ts keeps each as [name, icon, at].
				const stored =
					/** @type {{ richLinks?: { value?: Record<string, [string, string, number]> } } | undefined} */ (
						await storage.get(KEPT)
					)
				return stored?.richLinks?.value ?? {}
			}
			const deadline = Date.now() + t.run.waitTimeout

			while (Object.keys(await keptLinks()).length < LINKS.length) {
				if (Date.now() > deadline) {
					t.fail("the links were never kept")
				}
				await t.sleep(200)
			}

			await t.sleep(500)
			const kept = await keptLinks()
			const user = kept["user:156"]
			if (!user) {
				return t.fail("the profile link wasn't kept")
			}
			kept["user:156"] = ["Old Name", user[1], Date.now() - 3600e3]
			await storage.set({ [KEPT]: { richLinks: { value: kept } } })

			// Seen before, they show on the next page before any lookup could answer.
			await t.open("/transactions")
			await t.expectLoaded()

			const shown = new Map(await t.page.evaluate(addLinks, LINKS))
			const plain = LINKS.filter((link) => !shown.get(link))

			if (plain.length) {
				t.fail(`links seen before still waited on a lookup:\n      ${plain.join("\n      ")}`)
			}

			if (shown.get(LINKS[0]) !== "Old Name") {
				t.fail("a kept link didn't show its kept name first")
			}

			await t.page
				.waitForFunction(
					(selector, name) => document.querySelector(selector)?.textContent === name,
					{ timeout: t.run.waitTimeout, signal: t.signal },
					USER,
					realName,
				)
				.catch(() => t.fail(`a renamed link kept its old name instead of "${realName}"`))
		},
	},
	{
		// Recorded with an account that owns and has worn the item.
		name: "owned-facts",
		async run(t) {
			await t.open("/catalog/6984740059")
			await t.expectLoaded()

			const rows = ['[data-btr-fact="owned"]', '[data-btr-fact="equipped"]']
			await t.expect(rows)

			for (const row of rows) {
				const value = await t.text(`${row} .btr-item-fact-value`)
				if (!/\d{4}/.test(value)) {
					t.fail(`${row} shows "${value}", not a date`)
				}
			}
		},
	},
	{
		name: "store-shop-filter",
		async run(t) {
			t.fake("apis.roblox.com/payments-gateway/v1/payment-sessions", {}, { method: "POST" })
			// Server details come from asking gamejoin to join, which counts as a write.
			fakeJoins(t, 920587237, { status: 0 })

			await t.open("/games/920587237")
			await t.expectLoaded()
			await t.click("#tab-store")

			const filter = "select.btr-store-filter:has(option[value^='shop:'])"
			await t.expect(filter)

			const picked = await t.page.$eval(filter, (select) => {
				const option = [...select.options].find((entry) => entry.value.startsWith("shop:"))
				if (!option) {
					throw new Error("the store filter has no shop category")
				}
				select.value = option.value
				select.dispatchEvent(new Event("change", { bubbles: true }))
				return option.value
			})
			await t.sleep(1000)

			const now = await t.page.$eval(filter, (select) => select.value)
			if (now !== picked) {
				t.fail(`picking the shop category ${picked} left the filter on ${now}`)
			}

			const count = await t.text(".btr-store-count")
			if (!/ of /.test(count)) {
				t.fail(`the store count reads "${count}", not a filtered count`)
			}
		},
	},
	{
		// Our dialog stands in for Roblox's only for Plus accounts, so the account's Plus is faked.
		name: "send-robux-dialog",
		// Profile visits keep the viewer's real Plus state for half an hour.
		freshStorage: true,
		async run(t) {
			const RECIPIENT = "261"

			t.fake("apis.roblox.com/profile-platform-api/v1/profiles/get", ({ body }) => {
				const asked = JSON.parse(body || "{}")
				const headerOnly =
					asked.components?.length === 1 && asked.components[0].component === "UserProfileHeader"

				return asked.profileId !== RECIPIENT && headerOnly
					? {
							json: {
								profileId: asked.profileId,
								components: { UserProfileHeader: { isRobloxPlus: true } },
							},
						}
					: null
			})
			t.fake("apis.roblox.com/transfer/v1/robux-transfer/user-transfer-limit", {
				json: { perTransferLimit: 1000, dailyLimit: 5000, monthlyLimit: 20000, isParentBound: false },
			})
			t.fake(/economy\.roblox\.com\/v1\/users\/\d+\/currency/, { json: { robux: 3000 } })
			const sends = t.fake(
				"apis.roblox.com/transfer/v1/robux-transfer/",
				{ json: {} },
				{ method: "POST" },
			)

			await t.open(`/users/${RECIPIENT}/profile`)
			await t.expectLoaded()

			// Roblox's menu opens on pointer events, so these are real presses.
			await t.page.addStyleTag({ content: ".cookie-banner-bg { display: none !important; }" })
			await t.expect("#user-profile-header-contextual-menu-button", { visible: true })
			await t.page.click("#user-profile-header-contextual-menu-button")
			await t.expect(".btr-send-robux-menu-item", { visible: true })
			await t.page.click(".btr-send-robux-menu-item")
			await t.expect(".btr-send-robux-dialog .btr-send-robux-input")

			const limits = await t.page.$eval(".btr-send-robux-dialog", (dialog) => dialog.textContent)
			if (!/up to 1,000 Robux/.test(limits)) {
				t.fail("the limits line doesn't name the faked 1,000 Robux per transfer")
			}

			/** @param {string} amount */
			const typeAmount = async (amount) => {
				await t.page.$eval(".btr-send-robux-input", (input) => {
					;/** @type {HTMLInputElement} */ (input).value = ""
				})
				await t.page.type(".btr-send-robux-input", amount)
				return t.page.$eval(".btr-send-robux-actions button:last-child", (next) => next.disabled)
			}

			if (!(await typeAmount("2000"))) {
				t.fail("Next stayed enabled for more than the per-transfer limit")
			}
			if (await typeAmount("25")) {
				t.fail("Next stayed disabled for an allowed amount")
			}

			await t.click(".btr-send-robux-actions button:last-child")
			await t.expect(".btr-send-robux-send")

			if (sends.length) {
				t.fail("the dialog started a transfer before Send was pressed")
			}
		},
	},
	{
		// The servers come from the viewer's activity history, which only Chrome's service worker reaches.
		name: "recent-servers",
		async run(t) {
			const run = t.run
			if (run.browserName !== "chrome") {
				return
			}

			const PLACE = 606849621
			const RUNNING = "4f0c8a1e-0000-4000-8000-000000000001"
			const ENDED = "4f0c8a1e-0000-4000-8000-000000000002"

			/** @type {Set<unknown>} */
			const looked = new Set()
			fakeJoins(t, PLACE, (asked) => {
				looked.add(asked.gameId)
				return asked.gameId === RUNNING
					? {
							status: 2,
							joinScript: { UdmuxEndpoints: [{ Address: "128.116.1.10" }], PlaceId: PLACE },
						}
					: asked.gameId === ENDED
						? { status: 5 }
						: { status: 0 }
			})

			await t.open(`/games/${PLACE}`)
			await t.expectLoaded()

			const viewer = Number(
				await t.page.$eval('meta[name="user-data"]', (meta) => meta.getAttribute("data-userid")),
			)
			const now = Date.now()
			/**
			 * @param {string} gameId
			 * @param {number} hoursAgo
			 */
			const visit = (gameId, hoursAgo) => ({
				userId: viewer,
				type: 2,
				from: now - hoursAgo * 3600e3,
				to: now - (hoursAgo - 1) * 3600e3,
				placeId: PLACE,
				gameId,
			})

			const added = await run.inBackground(
				/** @param {ReturnType<typeof visit>[]} records */
				(records) =>
					/** @type {Promise<IDBValidKey[]>} */ (
						new Promise((resolve, reject) => {
							const open = indexedDB.open("rebtroblox-activity")
							open.onerror = () => reject(open.error)
							// The first load asked for the history, which made the background create the database.
							open.onsuccess = () => {
								const db = open.result
								if (!db.objectStoreNames.contains("presence")) {
									db.close()
									reject(new Error("the activity database doesn't exist yet"))
									return
								}
								const tx = db.transaction("presence", "readwrite")
								/** @type {IDBValidKey[]} */
								const ids = []
								for (const record of records) {
									const request = tx.objectStore("presence").add(record)
									request.onsuccess = () => ids.push(request.result)
								}
								tx.oncomplete = () => {
									db.close()
									resolve(ids)
								}
								tx.onerror = () => reject(tx.error)
							}
						})
					),
				[visit(ENDED, 5), visit(RUNNING, 2)],
			)

			try {
				await t.open(`/games/${PLACE}`)
				await t.expectLoaded()
				await t.click("#tab-game-instances")
				await t.expect(".btr-recent-servers .rbx-public-game-server-item")
				await t.page.waitForFunction(
					() =>
						[...document.querySelectorAll(".btr-recent-servers .rbx-game-status")].every(
							(status) => !status.textContent.includes("Checking"),
						),
					{ timeout: t.run.waitTimeout, signal: t.signal },
				)

				const cards = await t.page.$$eval(
					".btr-recent-servers .rbx-public-game-server-item",
					(items) =>
						items.map((item) => ({
							status: item.querySelector(".rbx-game-status")?.textContent ?? "",
							disabled: item.querySelector("button")?.disabled ?? null,
						})),
				)

				if (cards.length !== 2) {
					t.fail(`${cards.length} recent servers show, not the 2 visited`)
				}
				if (!cards[0]?.status.includes("Still running") || cards[0].disabled !== false) {
					t.fail(`the newest server reads "${cards[0]?.status}", not a running one to join`)
				}
				if (!cards[1]?.status.includes("Ended") || cards[1].disabled !== true) {
					t.fail(`the older server reads "${cards[1]?.status}", not an ended one`)
				}
				if (!cards.every((card) => /Joined .+\nPlayed /.test(card.status))) {
					t.fail("a recent server is missing when it was joined or how long it was played")
				}
				if (!looked.has(RUNNING) || !looked.has(ENDED)) {
					t.fail("gamejoin wasn't asked about both recent servers")
				}
			} finally {
				await run.inBackground(
					/** @param {IDBValidKey[]} ids */
					(ids) =>
						/** @type {Promise<void>} */ (
							new Promise((resolve) => {
								const open = indexedDB.open("rebtroblox-activity")
								open.onerror = () => resolve()
								open.onsuccess = () => {
									const tx = open.result.transaction("presence", "readwrite")
									for (const id of ids) {
										tx.objectStore("presence").delete(id)
									}
									tx.oncomplete = () => resolve()
								}
							})
						),
					added,
				)
			}
		},
	},
]
