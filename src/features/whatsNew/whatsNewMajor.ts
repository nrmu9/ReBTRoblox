import { emit } from "@/dom/btrEvents"
import { trapScroll } from "@/dom/util"
import type { SettingsPageName } from "@/features/settingsPanel/pageNames"
import { html } from "@/dom/html"
import { dialogFrame } from "@/ui/dialog"
import { stateLayer } from "@/ui/stateLayer"
import { req } from "@/dom/query"
import { on } from "@/dom/events"

export interface Note {
	title: string
	text: string
	/** The settings page it is found on, which the card can open. */
	page?: SettingsPageName
	/** Where a major release groups it. */
	section?: string
}

export interface Release {
	version: string
	notes: Note[]
	/** Makes it a major release, shown in the big dialog under this line. */
	headline?: string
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

const card = (note: Note, close: () => void) => {
	const element = html`<li class="btr-major-card radius-large bg-shift-100 flex flex-col gap-xsmall">
		<span class="text-title-medium content-default">${note.title}</span>
		<span class="text-body-medium content-muted">${note.text}</span>
	</li>`

	const page = note.page

	if (page) {
		const open = html<HTMLButtonElement>`<button type="button" class="btr-major-open text-label-medium">
			Open in settings
		</button>`
		on(open, "click", () => {
			close()
			openSettings(page)
		})
		element.append(open)
	}

	return element
}

/** The major release first, grouped by section; any smaller releases it skipped over go last. */
const sectionsOf = (major: Release, others: Release[]) => {
	const sections = new Map<string, Note[]>()

	for (const note of major.notes) {
		const name = note.section ?? "More"
		sections.set(name, [...(sections.get(name) ?? []), note])
	}

	for (const release of others) {
		if (release.notes.length) {
			sections.set(`In ${release.version}`, release.notes)
		}
	}

	return sections
}

/** Replaces the one showing, without counting it as dismissed. */
let replaceShown: (() => void) | null = null

export const showMajorRelease = (major: Release, others: Release[], onDismiss?: () => void): void => {
	replaceShown?.()

	const parts = html`<div>
		<div class="btr-major-hero">
			<span class="btr-major-version" aria-hidden="true">${major.version.replace(/\.0$/, "")}</span>
			<div class="flex flex-col gap-xsmall">
				<span class="text-label-medium content-muted">What's new</span>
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

	for (const [name, notes] of sectionsOf(major, others)) {
		const section = html`<section class="btr-major-section">
			<h3 class="text-title-large content-default margin-none">${name}</h3>
			<ul class="btr-major-grid"></ul>
		</section>`

		req(section, "ul").append(...notes.map((note) => card(note, close)))
		body.append(section)

		const chip = html<HTMLButtonElement>`<button
			type="button"
			class="btr-major-chip text-label-medium radius-circle bg-shift-100 content-default"
		>
			${name}
		</button>`
		on(chip, "click", () =>
			body.scrollTo({ top: section.offsetTop - body.offsetTop, behavior: "smooth" }),
		)
		chips.append(chip)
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
}
