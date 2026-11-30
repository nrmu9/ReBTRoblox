import { emit } from "@/dom/btrEvents"
import { trapScroll } from "@/dom/util"
import type { SettingsPageName } from "@/features/settingsPanel/pageNames"
import { html } from "@/dom/html"
import { dialogFrame } from "@/ui/dialog"
import { stateLayer, STATE_LAYER } from "@/ui/stateLayer"
import { findAll, req } from "@/dom/query"
import { on } from "@/dom/events"
import { iconClass, type Icon } from "@/ui/types"
import { illustrate, SPOTLIGHT_ORDER, type Spotlight } from "@/features/whatsNew/illustrations"

interface SectionLook {
	name: string
	/** Its navigation chip, short so they all fit on one line. */
	chip: string
	icon: Icon
	/** Tints its icon, chip dot and spotlight backdrops. */
	accent: string
}

/** A major release's sections, in the order they are shown. */
const SECTIONS = {
	people: { name: "Profiles and friends", chip: "Profiles", icon: "filled-two-people", accent: "#335fff" },
	games: { name: "Games and servers", chip: "Games", icon: "regular-controller", accent: "#00a86b" },
	site: { name: "Around the site", chip: "Site", icon: "filled-globe-simplified", accent: "#0b9fb5" },
	search: { name: "Search", chip: "Search", icon: "regular-magnifying-glass", accent: "#8b5cf6" },
	robux: { name: "Robux and purchases", chip: "Robux", icon: "regular-robux", accent: "#e09100" },
	items: { name: "Items and avatars", chip: "Items", icon: "regular-person", accent: "#e5489c" },
	activity: { name: "Activity", chip: "Activity", icon: "regular-bell", accent: "#f0642d" },
	privacy: { name: "Privacy", chip: "Privacy", icon: "regular-shield-check", accent: "#6366f1" },
} as const satisfies Record<string, SectionLook>

export type SectionId = keyof typeof SECTIONS

export interface Note {
	title: string
	text: string
	/** The settings page it is found on, which the note opens. */
	page?: SettingsPageName
	/** Where a major release groups it. */
	section?: SectionId
	/** Leads a major release, with a drawing of the feature. */
	spotlight?: Spotlight
}

export interface Release {
	version: string
	notes: Note[]
	/** Makes it a major release, shown in the big dialog under this line. */
	headline?: string
}

interface Group {
	name: string
	/** Without one, its section counts under the chip before it. */
	chip?: string
	icon: Icon
	accent?: string
	notes: Note[]
	/** Sits beside the next or previous group, both being short. */
	paired?: boolean
}

const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus cursor-pointer flex items-center justify-center stroke-none select-none radius-medium text-label-medium height-1000 padding-x-large"

// Not the shared button: this one has wider sides than Roblox's medium size.
const button = (label: string, emphasis: boolean) => {
	const element = html<HTMLButtonElement>`<button
		type="button"
		class="${BUTTON} ${emphasis ? "bg-action-emphasis content-action-emphasis" : "bg-action-standard content-action-standard"}"
	>
		<span class="text-no-wrap">${label}</span>
	</button>`
	element.prepend(stateLayer())
	return element
}

const openSettings = (page: SettingsPageName) => emit("btr-open-settings", page)

const accented = (element: HTMLElement, accent: string | undefined) => {
	if (accent) {
		element.style.setProperty("--btr-major-accent", accent)
	}
	return element
}

const arrow = () =>
	html<SVGSVGElement>`<svg class="btr-major-arrow" viewBox="0 0 16 16" aria-hidden="true">
		<path
			d="M6 3.5L10.5 8 6 12.5"
			fill="none"
			stroke="currentColor"
			stroke-width="1.6"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
	</svg>`

/** A button that opens the note's settings page, or a plain box for a note without one. */
const noteBox = (note: Note, className: string, close: () => void) => {
	const page = note.page

	if (!page) {
		return html`<div class="${className}"></div>`
	}

	const element = html<HTMLButtonElement>`<button
		type="button"
		class="${className} relative clip group/interactable focus-visible:outline-focus"
		title="Open in settings"
	>
		<span aria-hidden="true" class="${STATE_LAYER}"></span>
	</button>`

	on(element, "click", () => {
		close()
		openSettings(page)
	})
	return element
}

const spotlightCard = (note: Note & { spotlight: Spotlight }, close: () => void) => {
	const section = note.section && SECTIONS[note.section]
	const card = noteBox(note, "btr-major-spot", close)

	const stage = html`<span class="btr-major-stage" aria-hidden="true"></span>`
	stage.append(illustrate(note.spotlight))

	const text = html`<span class="btr-major-spot-text">
		<span class="btr-major-eyebrow text-label-small">${section?.name ?? ""}</span>
		<span class="btr-major-spot-title content-default">${note.title}</span>
		<span class="text-body-medium content-muted">${note.text}</span>
	</span>`

	if (note.page) {
		text.append(arrow())
	}

	card.prepend(stage, text)
	return accented(card, section?.accent)
}

const noteRow = (note: Note, close: () => void) => {
	const row = noteBox(note, "btr-major-item", close)
	row.prepend(
		html`<span class="btr-major-item-text">
			<span class="text-title-medium content-default">${note.title}</span>
			<span class="text-body-medium content-muted">${note.text}</span>
		</span>`,
	)

	if (note.page) {
		row.append(arrow())
	}

	const item = html`<li></li>`
	item.append(row)
	return item
}

const sectionIcon = (icon: Icon) =>
	html`<span class="btr-major-badge" aria-hidden="true">
		<span class="${iconClass(icon, "medium")}"></span>
	</span>`

/** Two neighbouring sections with this many notes or fewer sit side by side. */
const SHORT = 2

/** The major release's sections in their set order, then any smaller releases it skipped over. */
const groupsOf = (major: Release, others: Release[]) => {
	const listed = major.notes.filter((note) => !note.spotlight)
	const groups: Group[] = []

	for (const id of Object.keys(SECTIONS) as SectionId[]) {
		groups.push({ ...SECTIONS[id], notes: listed.filter((note) => note.section === id) })
	}

	groups.push({
		name: "More",
		chip: "More",
		icon: "regular-tag",
		notes: listed.filter((note) => !note.section),
	})

	for (const [index, release] of others.entries()) {
		groups.push({
			name: `In ${release.version}`,
			...(index ? {} : { chip: "Earlier" }),
			icon: "regular-tag",
			notes: release.notes,
		})
	}

	const shown = groups.filter((group) => group.notes.length)

	for (const [index, group] of shown.entries()) {
		const next = shown[index + 1]

		if (!group.paired && next && group.notes.length <= SHORT && next.notes.length <= SHORT) {
			group.paired = next.paired = true
		}
	}

	return shown
}

const spotlightsOf = (major: Release) =>
	major.notes
		.filter((note): note is Note & { spotlight: Spotlight } => !!note.spotlight)
		.toSorted((a, b) => SPOTLIGHT_ORDER.indexOf(a.spotlight) - SPOTLIGHT_ORDER.indexOf(b.spotlight))

/** Replaces the one showing, without counting it as dismissed. */
let replaceShown: (() => void) | null = null

export const showMajorRelease = (major: Release, others: Release[], onDismiss?: () => void): void => {
	replaceShown?.()

	const parts = html`<div>
		<div class="btr-major-hero">
			<span class="btr-major-version" aria-hidden="true">${major.version.replace(/\.0$/, "")}</span>
			<div class="flex flex-col gap-xsmall">
				<span class="btr-major-kicker text-label-medium">What's new</span>
				<h2 class="text-heading-medium content-default margin-none">ReBTRoblox ${major.version}</h2>
				<p class="text-body-large content-muted margin-none">${major.headline ?? ""}</p>
			</div>
			<button
				type="button"
				class="foundation-web-close-affordance flex stroke-none bg-none cursor-pointer clip group/interactable focus-visible:outline-focus padding-small radius-circle btr-major-close"
				aria-label="Close"
			>
				<span class="icon icon-regular-x size-[var(--icon-size-medium)]"></span>
			</button>
		</div>
		<div class="btr-major-chips" role="navigation" aria-label="Sections"></div>
		<div class="btr-major-body"></div>
		<div class="btr-major-actions flex gap-small"></div>
	</div>`

	const chips = req(parts, ".btr-major-chips")
	const body = req(parts, ".btr-major-body")
	trapScroll(body)

	const replaced = new AbortController()
	const close = () => void shown.close()

	/** Each section, and the chip that is marked while it is at the top. */
	const marks: { section: HTMLElement; chip: HTMLElement }[] = []
	let picked: HTMLElement | null = null

	const addSection = (chipLabel: string | undefined, accent: string | undefined, section: HTMLElement) => {
		body.append(accented(section, accent))
		const previous = marks.at(-1)?.chip

		if (!chipLabel && previous) {
			marks.push({ section, chip: previous })
			return
		}

		const chip = html<HTMLButtonElement>`<button
			type="button"
			class="btr-major-chip text-label-small radius-circle bg-shift-100 content-default"
		>
			${chipLabel ?? ""}
		</button>`
		on(chip, "click", () => {
			picked = chip
			markCurrent()
			body.scrollTo({ top: section.offsetTop - body.offsetTop, behavior: "smooth" })
		})
		chips.append(accented(chip, accent))
		marks.push({ section, chip })
	}

	const spotlights = spotlightsOf(major)

	if (spotlights.length) {
		const section = html`<section class="btr-major-section">
			<h3 class="text-title-large content-default margin-none">Highlights</h3>
			<div class="btr-major-spots"></div>
		</section>`
		req(section, ".btr-major-spots").append(...spotlights.map((note) => spotlightCard(note, close)))
		addSection("Highlights", undefined, section)
	}

	for (const group of groupsOf(major, others)) {
		const section = html`<section class="btr-major-section ${group.paired ? "btr-major-paired" : ""}">
			<div class="btr-major-heading">
				<h3 class="text-title-large content-default margin-none">${group.name}</h3>
			</div>
			<ul class="btr-major-list"></ul>
		</section>`

		req(section, ".btr-major-heading").prepend(sectionIcon(group.icon))
		req(section, "ul").append(...group.notes.map((note) => noteRow(note, close)))
		addSection(group.chip, group.accent, section)
	}

	function markCurrent() {
		const top = body.scrollTop + body.offsetTop + 48
		const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 4
		// A clicked chip stays lit, even when its section is too near the end to reach the top.
		let current = picked ?? marks[0]?.chip

		for (const [index, mark] of marks.entries()) {
			if (picked) {
				break
			}

			if (mark.section.offsetTop <= top || (atEnd && index === marks.length - 1)) {
				current = mark.chip
			}
		}

		for (const chip of findAll(chips, ":scope > button")) {
			if (chip === current) {
				chip.setAttribute("aria-current", "true")
			} else {
				chip.removeAttribute("aria-current")
			}
		}
	}
	on(body, "scroll", markCurrent, { passive: true })

	// The reader scrolling on their own hands the chips back to the scroll position.
	for (const type of ["wheel", "touchstart", "keydown", "pointerdown"] as const) {
		on(
			body,
			type,
			() => {
				picked = null
			},
			{ passive: true },
		)
	}

	const settings = button("Settings", false)
	const done = button("Got it", true)
	on(settings, "click", () => {
		close()
		openSettings("general")
	})
	on(done, "click", close)
	req(parts, ".btr-major-actions").append(settings, done)

	const closeButton = req(parts, ".btr-major-close")
	closeButton.prepend(stateLayer())
	on(closeButton, "click", close)

	const shown = dialogFrame(Array.from(parts.children), {
		title: req(parts, "h2"),
		className: "btr-major",
		overlayClass: "btr-major-overlay",
		closeButton: false,
		fade: true,
		signal: replaced.signal,
		onClose: () => {
			replaceShown = null

			if (!replaced.signal.aborted) {
				onDismiss?.()
			}
		},
	})

	replaceShown = () => replaced.abort()
	markCurrent()
}
