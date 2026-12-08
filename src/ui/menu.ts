import { html } from "@/dom/html"
import { onEscape, onOutsidePress, showPopup } from "@/ui/layers"
import { exit } from "@/ui/motion"
import { STATE_LAYER } from "@/ui/stateLayer"
import type { BtrClass } from "@/ui/types"
import { on } from "@/dom/events"
import { nodeOf } from "@/dom/query"
import { must } from "@/util"

const MENU =
	"btr-menu foundation-web-menu bg-surface-100 stroke-standard stroke-default shadow-transient-high radius-large"
const ITEM =
	"relative clip group/interactable focus-visible:outline-focus disabled:outline-none foundation-web-menu-item flex items-center content-default cursor-pointer stroke-none bg-none text-align-x-left width-full padding-x-large padding-y-medium gap-x-large radius-medium"

/** GAP sits between the anchor and the menu. EDGE is the least room between the menu and the window's edge. */
const GAP = 4
const EDGE = 8

export type MenuItemSize = "medium" | "large"

export interface MenuItemOptions {
	label: string
	role?: "menuitem" | "menuitemcheckbox"
	/** Red for removals. */
	alert?: boolean
	/** Roblox's account menu uses large text, smaller menus medium. */
	size?: MenuItemSize
	className?: BtrClass
	onSelect?: (ev: MouseEvent) => void
}

/** One of Roblox's menu rows. Its title is the `.foundation-web-menu-item-title` inside. */
export const menuItem = (options: MenuItemOptions): HTMLButtonElement => {
	const item = html<HTMLButtonElement>`<button
		type="button"
		class="${ITEM} text-body-${options.size ?? "medium"}"
		role="${options.role ?? "menuitem"}"
	>
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<span class="grow-1 foundation-web-menu-item-title text-no-wrap text-truncate-end"
			>${options.label}</span
		>
	</button>`

	if (options.alert) {
		item.classList.replace("content-default", "content-system-alert")
	}

	if (options.className) {
		item.classList.add(options.className)
	}

	if (options.onSelect) {
		on(item, "click", options.onSelect)
	}

	return item
}

export interface MenuLinkOptions {
	label: string
	href: string
	size?: MenuItemSize
	className?: BtrClass
}

/** A menu row that goes to a page so it opens in a new tab as any link would. */
export const menuLink = (options: MenuLinkOptions): HTMLAnchorElement => {
	const item = html<HTMLAnchorElement>`<a
		class="${ITEM} text-body-${options.size ?? "medium"}"
		role="menuitem"
		href="${options.href}"
	>
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<span class="grow-1 foundation-web-menu-item-title text-no-wrap text-truncate-end"
			>${options.label}</span
		>
	</a>`

	if (options.className) {
		item.classList.add(options.className)
	}

	on(item, "click", () => closeMenu())
	return item
}

export interface MenuOptions {
	/** Read out as the menu's name. */
	label: string
	className?: BtrClass
	/** Which of the anchor's edges it lines up with. The right one by default. */
	align?: "start" | "end"
	onClose?: () => void
}

export interface Menu {
	element: HTMLElement
	/** Moves it back beside its anchor. */
	place(): void
	close(): void
}

let current: Menu | null = null

export const closeMenu = (): void => current?.close()

/**
 * Opens Roblox's popup menu under the anchor, lined up with one of its edges and kept in the window.
 * It is a manual popover, since a light-dismiss one would close and reopen on a press of its anchor.
 * Closes on a press outside, Escape or a page scroll. Only one menu is open at a time.
 */
export const menu = (anchor: HTMLElement, children: readonly Node[], options: MenuOptions): Menu => {
	closeMenu()

	const element = html`<div class="${MENU}" role="menu" aria-label="${options.label}" data-state="open">
		<div class="padding-small flex flex-col"></div>
	</div>`

	must(element.firstElementChild, "menu body").append(...children)

	if (options.className) {
		element.classList.add(options.className)
	}

	const lifetime = new AbortController()

	const place = () => {
		const rect = anchor.getBoundingClientRect()
		const width = element.offsetWidth
		const left = options.align === "start" ? rect.left : rect.right - width
		element.style.left = `${Math.max(EDGE, Math.min(left, innerWidth - width - EDGE))}px`
		element.style.top = `${rect.bottom + GAP}px`
	}

	const close = () => {
		if (lifetime.signal.aborted) {
			return
		}

		lifetime.abort()
		void exit(element)
		anchor.setAttribute("aria-expanded", "false")

		if (current === shown) {
			current = null
		}

		options.onClose?.()
	}

	const shown: Menu = { element, place, close }
	current = shown

	onOutsidePress([element, anchor], close, lifetime.signal)
	onEscape(() => {
		close()
		anchor.focus()
	}, lifetime.signal)
	document.addEventListener("scroll", (ev) => !element.contains(nodeOf(ev.target)) && close(), {
		capture: true,
		signal: lifetime.signal,
	})

	anchor.setAttribute("aria-expanded", "true")
	showPopup(element, anchor)
	place()

	return shown
}
