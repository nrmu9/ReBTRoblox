// @ts-check
"use strict"

// Features whose page world code loads with their page's group rather than with inject.js.

/** @import { Test } from "../lib/types" */

const { fakeJoins } = require("../lib/joins")

const GAME = 920587237
const GAME_PAGE = `/games/${GAME}`
const BOOKMARK = "a.btr-bookmark-toggle"
const BOOKMARKED = ".btr-bookmark-icon.btr-bookmarked"
// The report for a missing React waits this long after load.
const REACT_REPORT_WAIT = 16000

/** @type {Test[]} */
module.exports = [
	{
		// Gift cards is a Next.js page with neither shell's user data, so the editor's features need both
		// the route change and the signed-in user found another way.
		name: "avatar-soft-navigation",
		async run(t) {
			await t.open("/giftcards")
			await t.expect('html[btr-loaded="true"]')

			const routed = await t.page.evaluate(() => {
				const router = Reflect.get(Reflect.get(window, "next") ?? {}, "router")
				if (typeof router?.push !== "function") {
					return false
				}
				Reflect.set(window, "btrSameDocument", true)
				router.push("/my/avatar")
				return true
			})
			if (!routed) {
				t.fail("the gift cards page has no Next.js router")
			}

			await t.expect([
				".btr-advanced-button",
				".btr-adjust-button",
				".btr-inventory-search",
				".btr-color-selector",
			])
			if (!(await t.page.evaluate(() => Reflect.get(window, "btrSameDocument") === true))) {
				t.fail("the avatar editor was loaded, not routed to")
			}
		},
	},
	{
		name: "home-bookmarks-row",
		async run(t) {
			t.fake("apis.roblox.com/payments-gateway/v1/payment-sessions", {}, { method: "POST" })
			fakeJoins(t, GAME, { status: 0 })

			await t.open(GAME_PAGE)
			await t.expectLoaded([BOOKMARK])
			await t.expectNone(BOOKMARKED)
			await t.click(BOOKMARK)
			await t.expect(BOOKMARKED)

			try {
				await t.open("/home")
				await t.expectLoaded()
				const shown = await t
					.race(
						t.page.waitForFunction(() => /(^|\n)Bookmarks(\n|$)/.test(document.body.innerText), {
							timeout: t.run.waitTimeout,
						}),
					)
					.then(
						() => true,
						() => false,
					)
				if (!shown) {
					t.fail("Home has no Bookmarks row for the bookmarked game")
				}
			} finally {
				await t.open(GAME_PAGE)
				await t.expectLoaded([BOOKMARKED])
				await t.click(BOOKMARK)
				await t.expectNone(BOOKMARKED)
			}
		},
	},
	{
		name: "profile-games",
		async run(t) {
			await t.open("/users/13645/profile")
			const selected = ".btr-profile-games .selected"
			await t.expectLoaded([`${selected} .btr-game-playbutton`])
			// Roblox addresses in a description become links.
			await t.expect(`${selected} .btr-game-desc-content a[href*="roblox.com"]`)

			const plays = await t.page.evaluate(async (play) => {
				/** @type {unknown[][]} */
				const calls = []
				const launcher = Reflect.get(Reflect.get(window, "Roblox") ?? {}, "GameLauncher")
				if (!launcher) {
					return null
				}
				launcher.joinMultiplayerGame = (/** @type {unknown[]} */ ...args) => calls.push(args)
				document.querySelector(play)?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
				await new Promise((done) => setTimeout(done, 500))
				return calls
			}, `${selected} .btr-game-playbutton`)

			if (!plays?.length || typeof plays[0]?.[0] !== "number") {
				t.fail(
					`Play should start the game through Roblox's launcher, but it made ${JSON.stringify(plays)}`,
				)
			}
		},
	},
	{
		name: "creator-store-routes",
		async run(t) {
			const started = Date.now()
			await t.open("https://create.roblox.com/")
			await t.expect('html[btr-loaded="true"]')
			// The landing page is built with Turbopack. A React the hook can't find goes to the error log.
			await t.sleep(Math.max(0, REACT_REPORT_WAIT - (Date.now() - started)))

			const LINKS = 'a[href*="/store/asset/"]'
			// Our buttons sit beside Get. Places have Open in Studio instead and get none.
			const GET = 'button[data-testid="getAsset"], button[data-testid="PLAYWRIGHT_getAsset"]'
			const PLACE = 'button[data-testid="open-place-in-studio"]'

			/**
			 * Opens the store's assets in turn without a reload, until one that can be got.
			 * @param {number} from
			 * @returns {Promise<number>} The index of the asset opened.
			 */
			const openAsset = async (from) => {
				for (let index = from; index < from + 5; index++) {
					// After going back, the list fills in a few at a time.
					await t.race(
						t.page.waitForFunction(
							(links, index) => document.querySelectorAll(links).length > index,
							{ timeout: t.run.waitTimeout },
							LINKS,
							index,
						),
					)
					const path = await t.page.$$eval(
						LINKS,
						(links, index) => {
							const link = links[index]
							link?.click()
							return link ? new URL(link.href).pathname : null
						},
						index,
					)
					if (!path) {
						break
					}

					await t.race(
						t.page.waitForFunction(
							(path) => location.pathname === path,
							{ timeout: t.run.waitTimeout },
							path,
						),
					)
					const got = await t.race(
						t.page.waitForSelector(`${GET}, ${PLACE}`, { timeout: t.run.waitTimeout }),
					)
					if (await got?.evaluate((button, place) => !button.matches(place), PLACE)) {
						await t.expect([".btr-download-button", ".btr-explorer-button"])
						return index
					}
					await t.page.goBack()
				}

				return t.fail(`none of the store's assets from ${from} could be got`)
			}

			await t.open("https://create.roblox.com/store/models")
			const first = await openAsset(0)
			await t.page.goBack()
			await openAsset(first + 1)
		},
	},
]
