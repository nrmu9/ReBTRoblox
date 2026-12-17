// @ts-check
"use strict"

// ReBTRoblox's own panels, opened on a page that has nothing else of ours to wait for.

/**
 * @import { ElementHandle } from "puppeteer-core"
 * @import { Test } from "../lib/types"
 */

const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

/** @type {Test[]} */
module.exports = [
	{
		name: "settings-panel",
		async run(t) {
			await t.open("/home")
			await t.expectLoaded()
			await t.dispatch("btr-open-settings", "general")
			await t.expect([
				".btr-settings-modal.btr-settings-open",
				".btr-settings-sidebar .btr-settings-tab",
				".btr-settings-search",
				'.btr-settings-page.selected[data-label="General"]',
			])

			if ((await t.count(".btr-settings-tab")) < 10) {
				t.fail("the settings panel has fewer tabs than it should")
			}

			// Switching pages renders each one. The profile page is a large one.
			await t.click('.btr-settings-tab[data-page="profile"]')
			await t.expect('.btr-settings-page.selected[data-label="Profile"] input[role="switch"]')
			// The panel is ours alone, so it should look the same every replay.
			await t.screenshot("profile-page", { selector: ".btr-settings", diff: 0.01 })

			await t.click('.btr-settings-tab[data-page="navigation"]')
			await t.click('.btr-nav-item[data-key="link:/catalog"] .btr-nav-rename')
			await t.page.keyboard.type("Catalog")
			await t.page.keyboard.press("Enter")
			await t.page.waitForFunction(() =>
				Array.from(document.querySelectorAll("ul.rbx-navbar a[href*='/catalog']")).every(
					(link) => link.textContent === "Catalog",
				),
			)

			await t.click('.btr-settings-tab[data-page="activity"]')
			await t.click("button.btr-activity-clear-all")
			await t.expect([".btr-confirm .btr-confirm-warning", ".btr-confirm button:disabled"])
			await t.page.keyboard.press("Escape")
			await t.page.waitForFunction(() => !document.querySelector(".btr-confirm"), { timeout: 5000 })
			await t.expect(".btr-settings-modal.btr-settings-open")

			// Two of the three overlap, and nothing else on the page records sessions this old.
			const backup = path.join(os.tmpdir(), `btr-e2e-${t.run.browserName}-${process.pid}.json`)
			const session = { userId: 156, type: 1, from: 1e12, to: 1e12 + 6e4 }
			const presence = [session, session, { ...session, from: 1e12 + 1e5, to: 1e12 + 2e5 }]
			fs.writeFileSync(backup, JSON.stringify({ version: 1, presence, events: [] }))

			try {
				const input = /** @type {ElementHandle<HTMLInputElement>} */ (
					await t.page.$("input.btr-activity-import-file")
				)
				await input.uploadFile(backup)
				const importSays = (/** @type {string} */ text) =>
					t.page.waitForFunction(
						(text) =>
							document.querySelector(".btr-activity-import-text")?.textContent?.includes(text),
						{ timeout: 10000, signal: t.signal },
						text,
					)
				await importSays("3 entries")
				await t.click("button.btr-activity-import")
				await importSays("Added 2 entries, skipped 1")
			} finally {
				fs.rmSync(backup, { force: true })
			}
		},
	},
	{
		name: "activity-panel",
		async run(t) {
			await t.open("/transactions")
			await t.expectLoaded()
			await t.dispatch("btr-open-settings", "activity")
			await t.click(".btr-activity-open-panel")
			await t.expect([
				".btr-activity-modal .btr-activity",
				".btr-activity-tabs [data-tab]",
				".btr-activity-close",
			])

			if ((await t.count(".btr-activity-tabs [data-tab]")) !== 5) {
				t.fail("the Activity panel should have 5 tabs")
			}

			for (const tab of ["recent", "you", "people", "games", "groups"]) {
				await t.click(`.btr-activity-tabs [data-tab="${tab}"]`)
				await t.page.waitForFunction(
					(tab) => {
						const panel = /** @type {HTMLElement | null} */ (
							document.querySelector(`.btr-activity-panel[data-tab="${tab}"]`)
						)
						return (
							panel &&
							!panel.hidden &&
							!("loading" in panel.dataset) &&
							panel.childElementCount > 0
						)
					},
					{ timeout: 10000, signal: t.signal },
					tab,
				)

				const failed = await t.page.$(`.btr-activity-panel[data-tab="${tab}"] .btr-activity-more`)
				if (failed && /Try again/.test(await failed.evaluate((el) => el.textContent))) {
					t.fail(`the Activity panel's ${tab} tab could not load`)
				}
			}

			await t.screenshot("panel")

			// Settings opened from the panel hands back to the tab it was opened from.
			await t.click(".btr-activity-settings")
			await t.expect('.btr-settings-page.selected[data-label="Activity"]', { visible: true })
			await t.click(".btr-settings-header .btr-settings-toggle")
			await t.expect('.btr-activity-modal.btr-settings-open [data-tab="groups"][aria-selected="true"]')
		},
	},
]
