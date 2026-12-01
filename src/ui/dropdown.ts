import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { observe } from "@/dom/watch"
import { INPUT_BOX, INPUT_HEIGHTS, INPUT_TEXT, type InputSize } from "@/ui/inputClasses"
import { exit } from "@/ui/motion"
import { openList, type OpenList } from "@/ui/dropdownList"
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

export type DropdownForOptions = Omit<DropdownOptions, "choices" | "value"> & { signal?: AbortSignal }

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
				<span
					class="foundation-web-menu-item-title text-no-wrap text-truncate-split content-emphasis"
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

	// Writes only what changed: a list watching its section for changes would see each one.
	const sync = () => {
		const text = select.options[select.selectedIndex]?.textContent ?? ""

		if (title.textContent !== text) {
			title.textContent = text
		}

		trigger.disabled = select.disabled

		for (const name of DISABLED) {
			element.classList.toggle(name, select.disabled)
		}
	}

	let shown: OpenList | null = null

	const close = (refocus: boolean) => {
		if (!shown) {
			return
		}

		shown.lifetime.abort()
		void exit(shown.list)
		shown = null
		trigger.setAttribute("aria-expanded", "false")
		trigger.dataset["state"] = "closed"

		if (refocus) {
			trigger.focus()
		}
	}

	const choose = (index: number) => {
		close(true)

		if (select.selectedIndex !== index) {
			select.selectedIndex = index
			sync()
			select.dispatchEvent(new Event("change", { bubbles: true }))
			options.onChange?.(select.value)
		}
	}

	const open = () => {
		if (shown || select.disabled) {
			return
		}

		shown = openList({ trigger, select, id, label: options.label, size: sizeName, choose, close })
		trigger.setAttribute("aria-expanded", "true")
		trigger.dataset["state"] = "open"
	}

	on(trigger, "click", () => (shown ? close(true) : open()))
	on(trigger, "keydown", (ev: KeyboardEvent) => {
		if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
			ev.preventDefault()
			open()
		}
	})

	on(select, "change", sync)
	observe(
		select,
		{ childList: true, subtree: true, characterData: true, attributes: true },
		() => sync(),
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
