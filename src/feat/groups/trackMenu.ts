import { defineFeature } from "@/core/features/define"
import { openTracked } from "@/feat/activity/open"
import { keepTrackLabel } from "@/feat/activity/trackMenu"
import { on } from "@/core/events"
import { find } from "@/core/query"

// The header's ... button, or its narrow window copy.
const MENU_BUTTON =
	".group-profile-header .contextual-menu-actions-btn, .group-profile-header .actions-container .MuiIconButton-root"
/** A menu opening this soon after the button was pressed is the header's. */
const PRESS_WINDOW = 5000

/** Keep track of this community in Activity, from the ... menu in its header. */
export const groupTrackMenuFeature = defineFeature({
	id: "groupTrackMenu",
	settings: "groups.enabled",
	pages: "groups",
	run(ctx) {
		const groupId = Number.parseInt(ctx.params[0] ?? "", 10)

		if (!Number.isSafeInteger(groupId)) {
			return
		}

		// Other menus look the same, so only one opened just after the header's button was pressed.
		let pressed = 0

		ctx.on(
			document,
			"click",
			(ev) => {
				if ((ev.target as Element).closest?.(MENU_BUTTON)) {
					pressed = Date.now()
				}
			},
			{ capture: true },
		)

		// Watched by entry, as the list can be drawn before its entries are.
		ctx.watch(".MuiMenu-list > li:not(.btr-track-menu-item)", (template) => {
			const list = template.parentElement!

			if (Date.now() - pressed > PRESS_WINDOW) {
				return
			}

			let item = find<HTMLElement>(list, ":scope > .btr-track-menu-item")

			if (!item) {
				// Roblox's own entries' look, without their ripple.
				item = document.createElement("li")
				item.className = `${template.className} btr-track-menu-item`
				item.setAttribute("role", "menuitem")
				item.tabIndex = -1
				keepTrackLabel(item, "group", groupId)

				on(item, "click", () => {
					list.closest(".MuiPopover-root")?.querySelector<HTMLElement>(".MuiBackdrop-root")?.click()
					// The page title is the name followed by - Roblox.
					openTracked(
						"group",
						groupId,
						document.title.replace(/ - Roblox$/, "") || `Community ${groupId}`,
					)
				})
			}

			// Last, after any entries drawn later.
			list.append(item)
		})
	},
})
