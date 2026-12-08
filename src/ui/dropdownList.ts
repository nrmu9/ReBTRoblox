import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import type { DropdownSize } from "@/ui/dropdown"
import { onEscape, onOutsidePress, showPopup } from "@/ui/layers"
import { STATE_LAYER } from "@/ui/stateLayer"

// Foundation's menu item size table. Its Dropdown passes its own size down to the items.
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
const DISABLED = "opacity-[0.5] pointer-events-none"

/** Radix's collision padding, the least room kept between the list and the window's edge. */
const EDGE = 10

/** Radix's typeahead. Keys typed within a second add up and one key repeated steps through. */
export const typeahead = () => {
	let search = ""
	let timer: ReturnType<typeof setTimeout> | undefined

	return {
		get typing() {
			return search !== ""
		},
		next<T>(key: string, items: readonly T[], text: (item: T) => string, current?: T): T | undefined {
			search += key
			clearTimeout(timer)
			timer = setTimeout(() => (search = ""), 1000)

			const repeated = search.length > 1 && search.split("").every((char) => char === search[0])
			const wanted = (repeated ? search[0]! : search).toLowerCase()
			const start = Math.max(current === undefined ? 0 : items.indexOf(current), 0)
			let order = [...items.slice(start), ...items.slice(0, start)]

			if (wanted.length === 1) {
				order = order.filter((item) => item !== current)
			}

			const found = order.find((item) => text(item).toLowerCase().startsWith(wanted))
			return found === current ? undefined : found
		},
	}
}

export type Typeahead = ReturnType<typeof typeahead>

export const optionText = (option: HTMLOptionElement): string => option.textContent?.trim() ?? ""

const isTyping = (ev: KeyboardEvent) => ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey

export interface ListOptions {
	trigger: HTMLButtonElement
	select: HTMLSelectElement
	id: string
	label: string
	size: DropdownSize
	/** Holds the list. By default the page, or the modal the trigger is in. */
	layer?: HTMLElement | undefined
	choose(option: HTMLOptionElement): void
	close(): void
}

export interface OpenList {
	list: HTMLElement
	/** Aborted on close, which takes its listeners with it. */
	lifetime: AbortController
	/** Redraws the choices after the select changed while open. */
	refresh(): void
}

let blocking = 0
let bodyPointerEvents = ""

/** Radix turns off pointer events outside an open select, so a press outside only closes it. */
const blockOutside = (signal: AbortSignal) => {
	if (blocking++ === 0) {
		bodyPointerEvents = document.body.style.pointerEvents
		document.body.style.pointerEvents = "none"
	}

	signal.addEventListener(
		"abort",
		() => {
			if (--blocking === 0) {
				document.body.style.pointerEvents = bodyPointerEvents
			}
		},
		{ once: true },
	)
}

/**
 * Roblox's dropdown list, placed as Radix does. It sits under the trigger at the same width, or above
 * it when there is more room there. The page under it neither scrolls nor takes presses while open.
 */
export const openList = (options: ListOptions): OpenList => {
	const { trigger, select } = options
	const lifetime = new AbortController()
	const { signal } = lifetime

	const list = html`<div role="listbox" id="${options.id}" class="${LIST}" data-state="open" tabindex="-1">
		<div role="presentation" class="${MENU}"></div>
	</div>`

	list.setAttribute("aria-label", options.label)
	const menu = req(list, ".foundation-web-menu")
	const search = typeahead()
	let items: HTMLButtonElement[] = []
	let choices: HTMLOptionElement[] = []
	let drawn = ""
	let pointer = ""

	const enabled = () => items.filter((item) => item.getAttribute("aria-disabled") !== "true")
	const focus = (item: HTMLElement | undefined) => item?.focus({ preventScroll: true })
	const reveal = (item: HTMLElement | undefined) => item?.scrollIntoView({ block: "nearest" })
	const pick = (item: HTMLButtonElement) => options.choose(choices[items.indexOf(item)]!)

	/** What the list shows, so it redraws only when that changed. */
	const shape = () =>
		Array.prototype.map
			.call(select.options, (option: HTMLOptionElement) =>
				[
					option.value,
					option.textContent,
					option.disabled,
					option.parentElement?.getAttribute("label"),
				].join("\u0001"),
			)
			.join("\u0002")

	const draw = () => {
		drawn = shape()
		items = []
		choices = []
		menu.replaceChildren()

		let group = menu.appendChild(html`<div role="group" class="padding-small"></div>`)
		let section: Element | null = null

		// By index because Firefox content scripts can't iterate page DOM lists.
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
				class="${ITEM} ${ITEM_SIZES[options.size]}${option.disabled ? ` ${DISABLED}` : ""}"
				style="outline-offset: 0"
			>
				<div class="grow-1 text-truncate-split flex flex-col ${TITLE_GAPS[options.size]}">
					<span
						class="foundation-web-menu-item-title text-no-wrap text-truncate-split content-emphasis"
						>${optionText(option)}</span
					>
				</div>
			</button>`

			if (option.title) {
				item.title = option.title
			}

			// Foundation leaves the hover tint off a disabled item, which only fades.
			if (option.disabled) {
				item.setAttribute("aria-disabled", "true")
				item.dataset["disabled"] = ""
			} else {
				item.prepend(html`<div aria-hidden="true" class="${STATE_LAYER}"></div>`)
			}

			items.push(item)
			choices.push(option)
			group.append(item)
		}
	}

	// On the list rather than each item so a redraw keeps them.
	const itemOf = (target: EventTarget | null) =>
		items.find((item) => item === target || item.contains(target as Node))

	// Hover moves the highlight as in Radix, so the keys go on from there. Leaving drops it.
	on(
		list,
		"pointermove",
		(ev: PointerEvent) => {
			pointer = ev.pointerType
			const item = itemOf(ev.target)

			if (item && item.getAttribute("aria-disabled") !== "true" && document.activeElement !== item) {
				focus(item)
			} else if (!item && items.includes(document.activeElement as HTMLButtonElement)) {
				focus(list)
			}
		},
		{ signal },
	)
	on(
		list,
		"pointerleave",
		() => items.includes(document.activeElement as HTMLButtonElement) && focus(list),
		{
			signal,
		},
	)
	on(list, "pointerdown", (ev: PointerEvent) => (pointer = ev.pointerType), { signal })
	// A mouse picks on release, so pressing on the trigger and letting go on a choice picks it.
	on(
		list,
		"pointerup",
		(ev: PointerEvent) => {
			const item = itemOf(ev.target)

			if (item && ev.pointerType === "mouse" && ev.button === 0) {
				pick(item)
			}
		},
		{ signal },
	)
	on(
		list,
		"click",
		(ev: MouseEvent) => {
			const item = itemOf(ev.target)

			if (item && (pointer !== "mouse" || ev.detail === 0)) {
				pick(item)
			}
		},
		{ signal },
	)

	const move = (from: number, step: number) => {
		for (let index = from + step; index >= 0 && index < items.length; index += step) {
			if (items[index]!.getAttribute("aria-disabled") !== "true") {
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
			const typing = search.typing

			if (isTyping(ev)) {
				const found = search.next(
					ev.key,
					enabled(),
					(item) => item.textContent?.trim() ?? "",
					items[at],
				)
				focus(found)
				reveal(found)
			}

			if ((ev.key === "Enter" || (ev.key === " " && !typing)) && at >= 0) {
				pick(items[at]!)
			} else if (ev.key === "ArrowDown") {
				move(at, 1)
			} else if (ev.key === "ArrowUp") {
				move(at < 0 ? items.length : at, -1)
			} else if (ev.key === "Home" || ev.key === "End") {
				move(ev.key === "Home" ? -1 : items.length, ev.key === "Home" ? 1 : -1)
			} else if (ev.key !== "Tab" && !isTyping(ev)) {
				return
			}

			// Tab stays in the list, as in Radix's.
			ev.preventDefault()
		},
		{ signal },
	)

	draw()
	showPopup(list, trigger, options.layer)

	const rect = trigger.getBoundingClientRect()
	list.style.width = `${rect.width}px`

	const padding = list.offsetHeight - menu.offsetHeight
	const below = innerHeight - rect.bottom - EDGE
	const above = rect.top - EDGE
	const up = list.offsetHeight > below && above > below

	menu.style.maxHeight = `${Math.max(0, (up ? above : below) - padding)}px`
	list.dataset["side"] = up ? "top" : "bottom"
	list.style.left = `${Math.max(EDGE, Math.min(rect.left, innerWidth - rect.width - EDGE))}px`
	list.style.top = `${up ? rect.top - list.offsetHeight : rect.bottom}px`

	const current = items[select.selectedIndex]
	const first = current?.getAttribute("aria-disabled") === "true" ? undefined : current
	const start = first ?? enabled()[0]
	focus(start ?? list)
	reveal(start)

	blockOutside(signal)
	// The press can't focus the page, so focus goes back to the trigger.
	onOutsidePress(
		[list, trigger],
		(ev) => {
			ev.preventDefault()
			options.close()
		},
		signal,
	)
	onEscape(() => options.close(), signal)

	// The page under the list doesn't scroll, as Radix locks it.
	const still = (ev: Event) => {
		const inside = menu.contains(ev.target as Node) && menu.scrollHeight > menu.clientHeight

		if (!inside && ev.cancelable) {
			ev.preventDefault()
		}
	}

	document.addEventListener("wheel", still, { capture: true, passive: false, signal })
	document.addEventListener("touchmove", still, { capture: true, passive: false, signal })
	document.addEventListener("scroll", (ev) => !list.contains(ev.target as Node) && options.close(), {
		capture: true,
		signal,
	})
	addEventListener("resize", () => options.close(), { signal })
	addEventListener("blur", () => options.close(), { signal })

	return {
		list,
		lifetime,
		refresh() {
			if (shape() === drawn) {
				return
			}

			const was = choices[items.indexOf(document.activeElement as HTMLButtonElement)]
			draw()
			const again = (was && items[choices.indexOf(was)]) ?? items[select.selectedIndex] ?? enabled()[0]
			focus(again ?? list)
		},
	}
}
