import { defineFeature } from "@/runtime/define"
import { observe } from "@/dom/watch"
import { find, findAll } from "@/dom/query"
import { stateLayer } from "@/ui/stateLayer"
import type { Dropdown } from "@/ui/dropdown"

type Dropdowns = typeof import("@/ui/dropdown")

const HEADER = "#transactions-web-app .dropdown-container.container-header"
const SOURCE = "btr-picker-source"

// Foundation's medium emphasis button, as button() builds it.
const EMPHASIS = [
	"foundation-web-button",
	"relative",
	"clip",
	"group/interactable",
	"focus-visible:outline-focus",
	"cursor-pointer",
	"flex",
	"items-center",
	"justify-center",
	"stroke-none",
	"padding-y-none",
	"select-none",
	"radius-medium",
	"text-label-medium",
	"height-1000",
	"padding-x-medium",
	"bg-action-emphasis",
	"content-action-emphasis",
	"btr-buy-robux",
]

/** Replaces Roblox's legacy dropdown with a Foundation select. Picking an option clicks its menu link. */
const upgradeDropdown = (ui: Dropdowns, group: HTMLElement, signal: AbortSignal) => {
	const menu = find(group, ".dropdown-menu")
	const toggle = find<HTMLButtonElement>(group, ".input-dropdown-btn")

	if (!menu || !toggle) {
		return
	}

	const label = group.parentElement?.querySelector("label")?.textContent?.trim() || "Choose"
	const select = document.createElement("select")
	let shown: Dropdown | null = null

	const read = () => {
		const links = findAll<HTMLAnchorElement>(menu, "a")
		const active = links.findIndex((link) => link.parentElement?.classList.contains("active"))

		shown?.setChoices(
			links.map((link, index) => ({ value: String(index), label: link.textContent?.trim() ?? "" })),
		)
		select.selectedIndex = active
		shown?.sync()
	}

	shown = ui.dropdownFor(select, {
		label,
		size: "medium",
		className: "btr-transactions-picker",
		signal,
		onChange: (value) => findAll<HTMLAnchorElement>(menu, "a")[Number(value)]?.click(),
	})
	shown.element.append(select)
	shown.trigger.id = toggle.id
	toggle.removeAttribute("id")
	group.classList.add(SOURCE)
	group.after(shown.element)
	read()

	observe(menu, { childList: true, subtree: true, characterData: true, attributes: true }, read, { signal })
}

/** Restyles Buy Robux as Foundation's emphasis button. React keeps the link, and keeps its classes while its props don't change. */
const upgradeBuyRobux = (link: HTMLElement) => {
	link.classList.remove("btn-growth-md", "btn-more")
	link.classList.add(...EMPHASIS)
	link.prepend(stateLayer())
}

const upgrade = (ui: Dropdowns, root: Element, signal: AbortSignal) => {
	const header = root.querySelector(HEADER)

	if (header) {
		for (const group of findAll<HTMLElement>(header, ".dropdown-btn > .input-group-btn")) {
			if (!group.classList.contains(SOURCE)) {
				upgradeDropdown(ui, group, signal)
			}
		}

		// Pickers whose legacy dropdown React has since replaced.
		for (const picker of findAll(header, ".btr-transactions-picker")) {
			if (!picker.previousElementSibling?.classList.contains(SOURCE)) {
				picker.remove()
			}
		}
	}

	const buy = root.querySelector<HTMLElement>("a.btn-growth-md[href*='/upgrades/robux']")

	if (buy && !buy.classList.contains("btr-buy-robux")) {
		upgradeBuyRobux(buy)
	}
}

/** Restyles the legacy dropdowns and Buy Robux on the Transactions page to match the Foundation controls added beside them. */
export const transactionControlsFeature = defineFeature({
	id: "transactionControls",
	pages: "money",
	async run(ctx) {
		const ui = await import("@/ui/dropdown")

		if (ctx.signal.aborted) {
			return
		}

		ctx.watch("#transactions-web-app", (app) => {
			const root = app.parentElement ?? app
			upgrade(ui, root, ctx.signal)
			observe(root, { childList: true, subtree: true }, () => upgrade(ui, root, ctx.signal), {
				signal: ctx.signal,
			})
		})
	},
})
