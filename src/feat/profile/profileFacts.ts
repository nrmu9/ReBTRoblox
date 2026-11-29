import { watch } from "@/core/hook"
import { html } from "@/core/html"

// Short facts about someone, such as whether they did Roblox's age check,
// listed where Roblox lists their join date: in the About dialog its "more"
// opens, and in the About box of the ReBTRoblox layout, which takes the place
// of that "more".

export interface ProfileFact {
	icon: string
	text: string
	/** Said on hover, to explain where it comes from. */
	title?: string
	/** Said in a quieter colour, for a fact that is an absence. */
	muted?: boolean
}

/** Each fact as it will be shown, in order, with null for one with nothing to say. */
type FactSlot = Promise<ProfileFact | null>

const ICON_CLASSES = "grow-0 shrink-0 basis-auto icon size-[var(--icon-size-xsmall)]"

/** A row as Roblox draws Join Date in the About dialog. */
const dialogRow = (fact: ProfileFact) =>
	html`<div class="items-center gap-xsmall flex btr-profile-fact" title="${fact.title ?? ""}">
		<span aria-hidden="true" class="${ICON_CLASSES} ${fact.icon}"></span>
		<span class="text-body-medium">${fact.text}</span>
	</div>`

/** The same, for the list under the stats in the ReBTRoblox About box. */
const boxItem = (fact: ProfileFact) =>
	html`<li class="btr-profile-fact items-center gap-xsmall flex" title="${fact.title ?? ""}">
		<span aria-hidden="true" class="${ICON_CLASSES} ${fact.icon}"></span>
		<span class="text-body-medium">${fact.text}</span>
	</li>`

/**
 * Fills `list` with the facts in order as each comes in, so a slow one
 * doesn't hold the rest back and none jumps around.
 */
const fill = (list: Element, slots: readonly FactSlot[], make: (fact: ProfileFact) => HTMLElement) => {
	const places = slots.map(() => {
		const place = document.createComment("btr-profile-fact")
		list.append(place)
		return place
	})

	slots.forEach((slot, index) => {
		void slot.then((fact) => {
			const place = places[index]

			if (fact && place.isConnected) {
				const node = make(fact)
				node.classList.toggle("content-muted", !!fact.muted)
				place.replaceWith(node)
			} else {
				place.remove()
			}
		})
	})
}

/** The section of the About dialog that has the join date in it, or its last section. */
const statisticsOf = (dialog: Element): Element | null => {
	// Through its own methods, as a content script can't iterate a page's list in Firefox.
	const sections = dialog.querySelectorAll(":scope div.gap-small.flex.flex-col")
	let withStats: Element | null = null

	sections.forEach((section) => {
		if (!withStats && section.querySelector(":scope > .items-center.gap-xsmall.flex")) {
			withStats = section
		}
	})

	return withStats ?? sections[sections.length - 1] ?? null
}

/** Lists the facts in the profile's About box and About dialog until `signal` says the page moved on. */
export const showProfileFacts = (slots: readonly FactSlot[], signal: AbortSignal): void => {
	if (!slots.length) {
		return
	}

	watch(
		".btr-profile-about .btr-profile-stats",
		(stats) => {
			if (stats.parentElement?.querySelector(":scope > .btr-profile-facts")) {
				return
			}

			const list = html`<ul class="btr-profile-facts flex flex-wrap justify-center gap-medium"></ul>`
			stats.after(list)
			fill(list, slots, boxItem)
		},
		{ signal },
	)

	// The About dialog is found by the class of its section headings, as their
	// text is in the viewer's language. Each heading is seen, the dialog once.
	const filled = new WeakSet<Element>()

	watch(
		"[role=dialog] .group-description-dialog-body-header",
		(heading) => {
			const dialog = heading.closest("[role=dialog]")
			const statistics = dialog && !filled.has(dialog) && statisticsOf(dialog)

			if (dialog && statistics) {
				filled.add(dialog)
				fill(statistics, slots, dialogRow)
			}
		},
		{ signal },
	)
}
