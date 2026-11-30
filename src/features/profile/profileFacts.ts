import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { ageCheckFact } from "@/features/profile/ageCheck"
import { friendedFromFact } from "@/features/profile/friendedFrom"
import { idVerificationFact } from "@/features/profile/idVerification"
import { profileViewer } from "@/features/profile/viewer"

export interface ProfileFact {
	icon: string
	text: string
	title?: string
	/** For a fact that is an absence. */
	muted?: boolean
}

type FactSlot = Promise<ProfileFact | null>

const ICON_CLASSES = "grow-0 shrink-0 basis-auto icon size-[var(--icon-size-xsmall)]"

const dialogRow = (fact: ProfileFact) =>
	html`<div class="items-center gap-xsmall flex btr-profile-fact" title="${fact.title ?? ""}">
		<span aria-hidden="true" class="${ICON_CLASSES} ${fact.icon}"></span>
		<span class="text-body-medium">${fact.text}</span>
	</div>`

const boxItem = (fact: ProfileFact) =>
	html`<li class="btr-profile-fact items-center gap-xsmall flex" title="${fact.title ?? ""}">
		<span aria-hidden="true" class="${ICON_CLASSES} ${fact.icon}"></span>
		<span class="text-body-medium">${fact.text}</span>
	</li>`

/** Each fact keeps its place, so a slow one doesn't hold the rest back and none jumps around. */
const fill = (list: Element, slots: readonly FactSlot[], make: (fact: ProfileFact) => HTMLElement) => {
	const places = slots.map(() => {
		const place = document.createComment("btr-profile-fact")
		list.append(place)
		return place
	})

	slots.forEach((slot, index) => {
		void slot.then((fact) => {
			const place = places[index]

			if (!place) {
				return
			}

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

	// The About dialog is found by its headings' class, as their text is in the viewer's language.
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

// One list for three settings, so each is checked here rather than gating the feature.
export const profileFactsFeature = defineFeature({
	id: "profileFacts",
	pages: "profile",
	live: false,
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (!viewer) {
			return
		}

		const { me, userId, own } = viewer
		const { settings } = ctx

		showProfileFacts(
			[
				!own && settings.isOn("profile.friendedFrom") ? friendedFromFact(me, userId) : null,
				settings.isOn("profile.ageCheckBadge") ? ageCheckFact(userId) : null,
				settings.isOn("profile.idVerifiedBadge") ? idVerificationFact(userId) : null,
			].filter((fact) => fact !== null),
			ctx.signal,
		)
	},
})
