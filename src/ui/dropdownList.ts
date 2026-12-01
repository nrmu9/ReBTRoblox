import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import type { DropdownSize } from "@/ui/dropdown"
import { onEscape, onOutsidePress } from "@/ui/layers"
import { STATE_LAYER } from "@/ui/stateLayer"

// Foundation's menu item size table, as its Dropdown passes its own size down to the items.
const ITEM_SIZES = {
	small: "text-body-small padding-x-medium padding-y-small gap-x-medium radius-medium",
	medium: "text-body-medium padding-x-medium padding-y-small gap-x-medium radius-medium",
} as const satisfies Record<DropdownSize, string>

const TITLE_GAPS = { small: "gap-y-xxsmall", medium: "gap-y-xsmall" } as const satisfies Record<
	DropdownSize,
	string
>

const LIST = "btr-picker-list padding-y-small foundation-web-portal-zindex"
const MENU =
	"foundation-web-menu bg-surface-100 stroke-standard stroke-default shadow-transient-high radius-large"
const LABEL =
	"foundation-web-menu-label flex items-center content-default text-truncate-split text-align-x-left width-full"
const ITEM =
	"relative clip group/interactable focus-visible:outline-focus disabled:outline-none foundation-web-menu-item flex items-center content-default text-truncate-split focus-visible:hover:outline-none cursor-pointer stroke-none bg-none text-align-x-left width-full"

/** The least room kept between the list and the window's edge. */
const EDGE = 8

export interface ListOptions {
	trigger: HTMLButtonElement
	select: HTMLSelectElement
	id: string
	label: string
	size: DropdownSize
	choose(index: number): void
	close(refocus: boolean): void
}

export interface OpenList {
	list: HTMLElement
	/** Aborted on close, which takes its listeners with it. */
	lifetime: AbortController
}

/**
 * Roblox's dropdown list, as Radix places it: under the trigger and at least as wide, or above it
 * when there is more room there.
 */
export const openList = (options: ListOptions): OpenList => {
	const { trigger, select } = options

	const list = html`<div role="listbox" id="${options.id}" class="${LIST}" data-state="open" tabindex="-1">
		<div role="presentation" class="${MENU}">
			<div role="group" class="padding-small"></div>
		</div>
	</div>`

	list.setAttribute("aria-label", options.label)
	const menu = req(list, ".foundation-web-menu")
	let group = req(list, "[role=group]")
	let section: Element | null = null
	const items: HTMLButtonElement[] = []

	// By index: Firefox content scripts can't iterate page DOM lists.
	for (let index = 0; index < select.options.length; index++) {
		const option = select.options[index]!
		const picked = index === select.selectedIndex
		const optgroup = option.parentElement instanceof HTMLOptGroupElement ? option.parentElement : null

		// An optgroup starts a group of its own under a separator and its label, as Roblox's menus do.
		if (optgroup && optgroup !== section) {
			section = optgroup
			group = html`<div role="group" class="padding-small">
				<div role="none" class="${LABEL} ${ITEM_SIZES[options.size]}">
					<div class="grow-1 text-truncate-split flex flex-col ${TITLE_GAPS[options.size]}">
						<span
							class="foundation-web-menu-label-title text-no-wrap text-truncate-split content-emphasis"
							>${optgroup.label}</span
						>
					</div>
				</div>
			</div>`
			menu.append(html`<div role="separator" class="foundation-web-menu-separator"></div>`, group)
		}

		const item = html<HTMLButtonElement>`<button
			type="button"
			role="option"
			tabindex="-1"
			aria-selected="${String(picked)}"
			data-state="${picked ? "checked" : "unchecked"}"
			class="${ITEM} ${ITEM_SIZES[options.size]}"
		>
			<div aria-hidden="true" class="${STATE_LAYER}"></div>
			<div class="grow-1 text-truncate-split flex flex-col ${TITLE_GAPS[options.size]}">
				<span class="foundation-web-menu-item-title text-no-wrap text-truncate-split content-emphasis"
					>${option.textContent ?? ""}</span
				>
			</div>
		</button>`

		item.disabled = option.disabled
		on(item, "click", () => options.choose(index))
		// Hover moves the highlight, as Roblox's does, so the keys go on from there.
		on(item, "pointermove", () => document.activeElement !== item && item.focus({ preventScroll: true }))
		items.push(item)
		group.append(item)
	}

	const lifetime = new AbortController()
	document.body.append(list)

	const rect = trigger.getBoundingClientRect()
	list.style.minWidth = `${rect.width}px`

	const padding = list.offsetHeight - menu.offsetHeight
	const below = innerHeight - rect.bottom - EDGE
	const above = rect.top - EDGE
	const up = list.offsetHeight > below && above > below

	menu.style.maxHeight = `${Math.max(0, (up ? above : below) - padding)}px`
	list.dataset["side"] = up ? "top" : "bottom"
	list.style.left = `${Math.max(EDGE, Math.min(rect.left, innerWidth - list.offsetWidth - EDGE))}px`
	list.style.top = `${up ? rect.top - list.offsetHeight : rect.bottom}px`

	const current = items[select.selectedIndex] ?? items.find((item) => !item.disabled)
	current?.focus({ preventScroll: true })
	current?.scrollIntoView({ block: "nearest" })

	const move = (from: number, step: number) => {
		for (let index = from + step; index >= 0 && index < items.length; index += step) {
			if (!items[index]!.disabled) {
				items[index]!.focus()
				return
			}
		}
	}

	on(
		list,
		"keydown",
		(ev: KeyboardEvent) => {
			const at = items.indexOf(document.activeElement as HTMLButtonElement)

			if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
				move(at, ev.key === "ArrowDown" ? 1 : -1)
			} else if (ev.key === "Home" || ev.key === "End") {
				move(ev.key === "Home" ? -1 : items.length, ev.key === "Home" ? 1 : -1)
			} else if (ev.key === "Tab") {
				options.close(true)
			} else if (ev.key.length === 1 && ev.key !== " " && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
				// A letter goes to the next choice starting with it.
				const key = ev.key.toLowerCase()
				const order = [...items.slice(at + 1), ...items.slice(0, at + 1)]
				order
					.find((item) => !item.disabled && item.textContent?.trim().toLowerCase().startsWith(key))
					?.focus()
			} else {
				return
			}

			ev.preventDefault()
		},
		{ signal: lifetime.signal },
	)

	onOutsidePress([list, trigger], () => options.close(false), lifetime.signal)
	onEscape(() => options.close(true), lifetime.signal)
	document.addEventListener("scroll", (ev) => !list.contains(ev.target as Node) && options.close(false), {
		capture: true,
		signal: lifetime.signal,
	})
	addEventListener("resize", () => options.close(false), { signal: lifetime.signal })

	return { list, lifetime }
}
