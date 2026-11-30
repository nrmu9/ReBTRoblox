import { defineFeature, type FeatureContext } from "@/core/features/define"
import { on } from "@/core/events"
import { find, findAll } from "@/core/query"

// The same menu opens from the mobile buttons, which still show them all.
const DESKTOP = ".buttons-show-on-desktop"

/** The hidden header buttons stay where React put them; the ... menu clicks them. */
const foldHeaderButtons = (ctx: FeatureContext, userId: number) => {
	ctx.watch<HTMLElement>(
		`.foundation-web-menu:has(a[role=menuitem][href="/users/${userId}/inventory"])`,
		(menu) => {
			const dialog = menu.closest("[role=dialog]")
			const trigger = dialog?.id ? document.querySelector(`[aria-controls="${dialog.id}"]`) : null
			const group = find(menu, "[role=group]")
			const template = find<HTMLElement>(menu, "button[role=menuitem]:not([class*=btr-])")

			if (!trigger?.closest(DESKTOP) || !group || !template || find(menu, ".btr-folded-menu-item")) {
				return
			}

			const buttons = findAll<HTMLButtonElement>(
				document,
				`${DESKTOP} .button-container > button:not(:first-child)`,
			)

			// Backwards, as each goes in at the top, so they keep their order.
			for (let index = buttons.length - 1; index >= 0; index--) {
				const button = buttons[index]
				const item = template.cloneNode(true) as HTMLElement
				item.classList.add("btr-folded-menu-item")
				item.removeAttribute("data-radix-collection-item")

				const title = find(item, ".foundation-web-menu-item-title")
				if (title) {
					title.textContent = button.textContent?.trim() ?? ""
				}

				on(item, "click", () => {
					button.click()
					setTimeout(() =>
						menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
					)
				})

				group.prepend(item)
			}
		},
	)
}

/** Roblox's header in the classic layout: one button, the rest in its ... menu. */
export const classicHeaderFeature = defineFeature({
	id: "classicHeader",
	settings: ["profile.enabled", "profile.classicLayout", "profile.classicHeader"],
	pages: "profile",
	live: false,
	async run(ctx) {
		const body = await ctx.waitFor<HTMLElement>("body")

		if (!body) {
			return
		}

		body.classList.add("btr-profile-classic-header")
		ctx.signal.addEventListener("abort", () => body.classList.remove("btr-profile-classic-header"), {
			once: true,
		})

		const userId = Number.parseInt(ctx.params[0] ?? "", 10)

		if (Number.isSafeInteger(userId)) {
			foldHeaderButtons(ctx, userId)
		}
	},
})
