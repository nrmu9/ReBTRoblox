import { defineFeature, type FeatureContext } from "@/runtime/define"
import { find, findAll } from "@/dom/query"
import { menuEntry, onProfileMenu } from "@/features/profile/profileMenu"
import { toUserId, type UserId } from "@/api/ids"

// The same menu opens from the mobile buttons, which still show them all.
const DESKTOP = ".buttons-show-on-desktop"

/** The hidden header buttons stay where React put them. The ... menu clicks them. */
const foldHeaderButtons = (ctx: FeatureContext, userId: UserId) =>
	onProfileMenu(
		userId,
		(menu) => {
			const dialog = menu.closest("[role=dialog]")
			const trigger = dialog?.id ? document.querySelector(`[aria-controls="${dialog.id}"]`) : null
			const group = find(menu, "[role=group]")

			if (!trigger?.closest(DESKTOP) || !group || find(menu, ".btr-folded-menu-item")) {
				return
			}

			const buttons = findAll(document, `${DESKTOP} .button-container > button:not(:first-child)`)

			// Backwards, as each goes in at the top, so they keep their order.
			for (const button of buttons.toReversed()) {
				const item = menuEntry(menu, "btr-folded-menu-item", button.textContent?.trim() ?? "", () =>
					button.click(),
				)

				if (item) {
					group.prepend(item)
				}
			}
		},
		ctx.signal,
	)

/** Roblox's header in the classic layout, with one button and the rest in its ... menu. */
export const classicHeaderFeature = defineFeature({
	id: "classicHeader",
	settings: ["profile.enabled", "profile.classicLayout", "profile.classicHeader"],
	pages: "profile",
	live: false,
	async run(ctx) {
		const body = await ctx.waitFor("body")

		if (!body) {
			return
		}

		body.classList.add("btr-profile-classic-header")
		ctx.signal.addEventListener("abort", () => body.classList.remove("btr-profile-classic-header"), {
			once: true,
		})

		const userId = toUserId(Number.parseInt(ctx.params[0] ?? "", 10))

		if (Number.isSafeInteger(userId)) {
			foldHeaderButtons(ctx, userId)
		}
	},
})
