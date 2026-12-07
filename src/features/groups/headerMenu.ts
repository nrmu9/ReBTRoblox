import type { FeatureContext } from "@/runtime/define"
import { on } from "@/dom/events"
import { find } from "@/dom/query"

// The header's ... button, or its narrow window copy.
const MENU_BUTTON =
	".group-profile-header .contextual-menu-actions-btn, .group-profile-header .actions-container .MuiIconButton-root"
/** A menu opening this soon after the button was pressed is the header's. */
const PRESS_WINDOW = 5000

export interface GroupMenuItem {
	/** Marks the entry: btr-<key>-menu-item. */
	key: string
	/** Read each time the menu opens. */
	label: () => string
	run: () => void
}

/** An entry at the end of the ... menu in a community's header. */
export const addGroupMenuItem = (ctx: FeatureContext, entry: GroupMenuItem): void => {
	const className = `btr-${entry.key}-menu-item`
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
	ctx.watch(".MuiMenu-list > li:not([class*=btr-])", (template) => {
		const list = template.parentElement!

		if (Date.now() - pressed > PRESS_WINDOW) {
			return
		}

		let item = find<HTMLElement>(list, `:scope > .${className}`)

		if (!item) {
			// Roblox's own entries' look, without their ripple.
			item = document.createElement("li")
			item.className = `${template.className} ${className}`
			item.setAttribute("role", "menuitem")
			item.tabIndex = -1

			on(item, "click", () => {
				list.closest(".MuiPopover-root")?.querySelector<HTMLElement>(".MuiBackdrop-root")?.click()
				entry.run()
			})
		}

		item.textContent = entry.label()
		// Last, after any entries drawn later.
		list.append(item)
	})
}
