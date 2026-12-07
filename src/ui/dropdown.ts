import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { observe } from "@/dom/watch"
import { INPUT_BOX, INPUT_HEIGHTS, INPUT_TEXT, type InputSize } from "@/ui/inputClasses"
import { exit } from "@/ui/motion"
import { openList, optionText, typeahead, type OpenList } from "@/ui/dropdownList"
import { STATE_LAYER } from "@/ui/stateLayer"
import type { BtrClass } from "@/ui/types"

// Pages load this with import(): main.js would otherwise carry it, as two page scripts use it.

export type DropdownSize = Exclude<InputSize, "large">

// Foundation's Dropdown chevron size table.
const CHEVRONS = { small: "size-400", medium: "size-500" } as const satisfies Record<DropdownSize, string>

const TRIGGER = `relative clip group/interactable outline-none ${INPUT_BOX} flex items-center justify-between width-full cursor-pointer content-default padding-x-medium`
const DISABLED = ["opacity-[0.5]", "pointer-events-none"]

export interface DropdownChoice {
	value: string
	label: string
}

export interface DropdownOptions {
	/** Read out as its name. */
	label: string
	choices?: readonly DropdownChoice[]
	value?: string
	size?: DropdownSize
	className?: BtrClass
	onChange?: (value: string) => void
}

export type DropdownForOptions = Omit<DropdownOptions, "choices" | "value"> & {
	signal?: AbortSignal
	/** Holds the list instead of the page, for a dropdown in a layer above Roblox's portals. */
	layer?: HTMLElement
}

export interface Dropdown {
	/** The trigger's box, to place; the trigger fills its width. */
	element: HTMLElement
	/** Holds the choices and the value and fires change, as a select does; never shown. */
	select: HTMLSelectElement
	trigger: HTMLButtonElement
	/** Replaces the choices, keeping the value when it is still one of them. */
	setChoices(choices: readonly DropdownChoice[]): void
	/** Shows the value code gave the select, which fires nothing. */
	sync(): void
}

let lists = 0

/**
 * Roblox Foundation's dropdown, driven by a select: it shows the select's choice and opens
 * Roblox's menu to pick another, which it sets on the select with a change event. The select can
 * be Roblox's own, kept in its place and only hidden.
 */
export const dropdownFor = (select: HTMLSelectElement, options: DropdownForOptions): Dropdown => {
	const sizeName = options.size ?? "medium"
	const id = `btr-picker-${++lists}`

	const element = html`<div class="btr-picker flex flex-col">
		<button
			type="button"
			role="combobox"
			aria-haspopup="listbox"
			aria-controls="${id}"
			aria-expanded="false"
			aria-label="${options.label}"
			data-state="closed"
			class="${TRIGGER} ${INPUT_HEIGHTS[sizeName]} ${INPUT_TEXT[sizeName]}"
		>
			<div aria-hidden="true" class="${STATE_LAYER}"></div>
			<div class="grow-1 text-truncate-split text-align-x-left">
				<span style="pointer-events: none"
					><span
						class="foundation-web-menu-item-title text-no-wrap text-truncate-split content-emphasis"
					></span
				></span>
			</div>
			<span
				aria-hidden="true"
				class="${CHEVRONS[sizeName]} icon icon-regular-chevron-large-down content-default"
			></span>
		</button>
	</div>`

	const trigger = req<HTMLButtonElement>(element, "button")
	const title = req(trigger, ".foundation-web-menu-item-title")
	select.classList.add("btr-picker-model")
	select.tabIndex = -1
	select.setAttribute("aria-hidden", "true")

	if (options.className) {
		element.classList.add(options.className)
	}

	// No other choice to make, so there is nothing to open.
	const inert = () => {
		if (select.disabled) {
			return true
		}

		for (let index = 0; index < select.options.length; index++) {
			if (index !== select.selectedIndex && !select.options[index]!.disabled) {
				return false
			}
		}

		return true
	}

	// Writes only what changed: a list watching its section for changes would see each one.
	const sync = () => {
		const option = select.options[select.selectedIndex]
		const text = option?.textContent ?? ""

		if (title.textContent !== text) {
			title.textContent = text
		}

		if (trigger.title !== (option?.title ?? "")) {
			trigger.title = option?.title ?? ""
		}

		const disabled = inert()

		if (trigger.disabled !== disabled) {
			trigger.disabled = disabled
		}

		for (const name of DISABLED) {
			element.classList.toggle(name, disabled)
		}

		if (disabled) {
			close(false)
		}
	}

	let shown: OpenList | null = null

	// Radix puts focus back on the trigger however the list closes.
	const close = (refocus = true) => {
		if (!shown) {
			return
		}

		shown.lifetime.abort()
		void exit(shown.list)
		shown = null
		trigger.setAttribute("aria-expanded", "false")
		trigger.dataset["state"] = "closed"

		if (refocus) {
			trigger.focus({ preventScroll: true })
		}
	}

	const pick = (option: HTMLOptionElement) => {
		if (option.disabled || option.selected) {
			return
		}

		option.selected = true
		sync()
		select.dispatchEvent(new Event("change", { bubbles: true }))
		options.onChange?.(select.value)
	}

	const choose = (option: HTMLOptionElement) => {
		close()
		pick(option)
	}

	const open = () => {
		if (shown || inert()) {
			return
		}

		shown = openList({
			trigger,
			select,
			id,
			label: options.label,
			size: sizeName,
			layer: options.layer ?? document.body,
			choose,
			close,
		})
		trigger.setAttribute("aria-expanded", "true")
		trigger.dataset["state"] = "open"
	}

	let pointer = ""

	// A mouse opens it on press, as Radix's does; touch and pen wait for the click.
	on(trigger, "pointerdown", (ev: PointerEvent) => {
		pointer = ev.pointerType

		if (ev.pointerType !== "mouse" || ev.button !== 0 || ev.ctrlKey) {
			return
		}

		if (trigger.hasPointerCapture(ev.pointerId)) {
			trigger.releasePointerCapture(ev.pointerId)
		}

		ev.preventDefault()

		if (shown) {
			close()
		} else {
			open()
		}
	})
	on(trigger, "click", (ev: MouseEvent) => {
		if (pointer === "mouse" && ev.detail > 0) {
			return
		}

		if (shown) {
			close()
		} else {
			open()
		}
	})

	// Typing picks the next choice starting with it without opening, as Radix's does.
	const search = typeahead()

	on(trigger, "keydown", (ev: KeyboardEvent) => {
		const typing = search.typing

		if (!shown && ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
			const choices = Array.prototype.filter.call(
				select.options,
				(option: HTMLOptionElement) => !option.disabled,
			) as HTMLOptionElement[]
			const found = search.next(ev.key, choices, optionText, select.options[select.selectedIndex])

			if (found) {
				pick(found)
			}
		}

		if (typing && ev.key === " ") {
			return
		}

		if (ev.key === "Enter" || ev.key === " " || ev.key === "ArrowDown" || ev.key === "ArrowUp") {
			ev.preventDefault()
			open()
		}
	})

	on(select, "change", sync)
	observe(
		select,
		{ childList: true, subtree: true, characterData: true, attributes: true },
		() => {
			sync()
			shown?.refresh()
		},
		options.signal ? { signal: options.signal } : {},
	)
	options.signal?.addEventListener("abort", () => close(false), { once: true })

	sync()

	return {
		element,
		select,
		trigger,
		setChoices(choices) {
			const value = select.value
			select.replaceChildren(
				...choices.map((choice) => {
					const option = document.createElement("option")
					option.value = choice.value
					option.textContent = choice.label
					return option
				}),
			)

			if (choices.some((choice) => choice.value === value)) {
				select.value = value
			}

			sync()
		},
		sync,
	}
}

/** Roblox Foundation's dropdown, holding its own select. */
export const dropdown = (options: DropdownOptions): Dropdown => {
	const select = document.createElement("select")
	const shown = dropdownFor(select, options)
	shown.element.append(select)
	shown.setChoices(options.choices ?? [])

	if (options.value !== undefined) {
		select.value = options.value
		shown.sync()
	}

	return shown
}
