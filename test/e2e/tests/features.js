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

module.exports = [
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
