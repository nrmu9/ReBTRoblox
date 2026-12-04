"use strict"

// Features checked by using them, past their parts showing up.

// A row's link only counts if the press lands on it; the page stays put, as navigating would need recordings.
const catchOpens = (page) =>
	page.evaluate(() => {
		window.__btrOpened = []
		for (const type of ["click", "auxclick"]) {
			window.addEventListener(
				type,
				(ev) => {
					const link = ev.target.closest?.("#btr-fastsearch-container a[href]")
					if (link) {
						ev.preventDefault()
						window.__btrOpened.push(`${ev.button} ${new URL(link.href).pathname}`)
					}
				},
				true,
			)
		}
	})

// Roblox's outfit pictures come back removed, so each is rebuilt; other kinds in the batch get a stand-in.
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

module.exports = [
	{
		// One saved outfit, so its rebuild asks for the same things in the same order every time.
		name: "outfit-rebuild",
		async run(t) {
			await t.open("/users/161/profile")
			await t.expectLoaded([".profile-header-buttons, .user-profile-header"])

			// The outfits and their pictures come from the extension's own requests.
			if (!t.needsOwnRequests(true).length) {
				return
			}

			t.fake("thumbnails.roblox.com/v1/batch", removedOutfitPictures, { method: "POST" })
			await t.page.addStyleTag({ content: ".cookie-banner-bg { display: none !important; }" })

			// Roblox's menu opens on a press; the header keeps a hidden copy for small screens.
			const more = await t.page.waitForFunction(
				() =>
					[...document.querySelectorAll(".user-profile-header button[aria-haspopup]")].find(
						(button) => button.offsetParent,
					),
				{ timeout: 15000 },
			)
			await more.asElement().click()
			await t.expect(".btr-menu-outfits", { visible: true })
			await t.page.$eval(".btr-menu-outfits", (item) => item.click())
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

			// The model, its icons and Studio's packages come from the extension's own requests.
			if (!t.needsOwnRequests(true).length) {
				return
			}

			const panel = ".btr-explorer-popover.visible"
			await t.click(".btr-explorer-button")
			await t.expect(`${panel} .btr-explorer-item`, { timeout: 25000 })

			// Every row shown gets Studio's icon, not the old sprite.
			await t.page
				.waitForFunction(
					(panel) => {
						const icons = [...document.querySelectorAll(`${panel} .btr-explorer-icon`)].filter(
							(icon) => icon.offsetParent,
						)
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

			await t.page.$$eval(`${panel} .btr-explorer-item`, (items) => items[1]?.click())
			await t.expect(`${panel} .btr-properties-header`, { visible: true })
			const header = await t.text(`${panel} .btr-properties-header`)
			if (!header.includes('"Handle"')) {
				t.fail(`the properties are for ${header}, not the Handle`)
			}

			// Studio's keys: Left closes then climbs, Right goes down then opens, Down moves on.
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
				items[1].click(),
			)
			await t.page
				.waitForFunction(
					(panel) =>
						document.querySelector(`${panel} .btr-explorer-models`)?.textContent.trim() ===
						"SpecialMesh",
					{ timeout: 5000 },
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
			await t.open("/users/261/profile")
			await t.expectLoaded([".btr-profile-games"])

			// The experiences come from the extension's own requests.
			if (!t.needsOwnRequests(true).length) {
				return
			}

			await t.page.addStyleTag({ content: ".cookie-banner-bg { display: none !important; }" })
			const section = ".btr-profile-games"
			const nav = `${section} .btr-page-nav`
			await t.expect(`${nav} .btr-pager-box input`, { visible: true, timeout: 25000 })

			const state = () =>
				t.page.$eval(section, (games) => ({
					box: games.querySelector(".btr-pager-box input").value,
					total: Number(games.querySelector(".btr-pager-total").textContent),
					shown: [...games.querySelectorAll(".btr-game")]
						.map((item, index) => (item.style.display === "none" ? -1 : index))
						.filter((index) => index >= 0),
					selected: [...games.querySelectorAll(".btr-game")].findIndex((item) =>
						item.classList.contains("selected"),
					),
				}))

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
			if (!(await t.page.$eval(prev, (button) => button.disabled))) {
				t.fail("Previous is enabled on the first page")
			}

			await t.click(next)
			await expectPage(2, "Next")
			await t.click(prev)
			await expectPage(1, "Previous")

			const type = async (text) => {
				await t.page.click(`${nav} .btr-pager-box input`, { count: 3 })
				await t.page.keyboard.type(text)
				await t.page.keyboard.press("Enter")
			}

			await type("3")
			await expectPage(3, "typing 3")

			// Past the end goes to the last page.
			await type("999")
			await expectPage(start.total, "typing 999")
			if (!(await t.page.$eval(next, (button) => button.disabled))) {
				t.fail("Next is enabled on the last page")
			}

			// Not a number puts the current page back.
			await type("x")
			await expectPage(start.total, "typing x")
		},
	},
	{
		name: "quick-search-press",
		async run(t) {
			await t.open("/home")
			await t.expectLoaded(["#btr-fastsearch-container"])

			// The rows come from the extension's own requests.
			if (!t.needsOwnRequests(true).length) {
				return
			}

			// Games and items come in while the button is held down, which redraws the rows.
			t.slow("/search-api/omni-search", 2000)
			t.slow("/v2/search/items/details", 2000)
			await catchOpens(t.page)
			// A fresh profile gets Roblox's cookie banner over the page.
			await t.page.addStyleTag({ content: ".cookie-banner-bg { display: none !important; }" })

			const press = async (name, userId, button) => {
				const input = await t.page.$("#navbar-universal-search input, .navbar-search input")
				await input.click({ count: 3 })
				// At once, so Roblox asks for suggestions once and not for every part typed.
				await t.page.keyboard.sendCharacter(name)

				const row = `#btr-fastsearch-container [data-key="user:${userId}"]`
				await t.expect(row, { visible: true })
				const box = await (await t.page.$(row)).boundingBox()

				await t.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
				await t.page.mouse.down({ button })
				await t.sleep(3000)
				await t.page.mouse.up({ button })
				await t.sleep(300)

				const opened = await t.page.evaluate(() => window.__btrOpened.splice(0))
				const wanted = `${button === "middle" ? 1 : 0} /users/${userId}/profile`
				if (!opened.includes(wanted)) {
					t.fail(`a ${button} press on ${name}'s row opened ${opened.join(", ") || "nothing"}`)
				}

				// What came in meanwhile shows once the button is up.
				await t.expect('#btr-fastsearch-container [data-key^="game:"]')
			}

			await press("Roblox", 1, "left")
			await press("builderman", 156, "middle")
		},
	},
]
