import { trapScroll } from "@/core/dom"
import { html } from "@/core/html"
import { leave } from "@/core/leave"

export interface Note {
	title: string
	text: string
	/** The settings page it is found on, which the card can open. */
	page?: string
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

const stateLayer = () =>
	html`<span
		aria-hidden="true"
		class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)]"
	></span>`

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

const openSettings = (page: string) =>
	document.dispatchEvent(new CustomEvent("btr-open-settings", { detail: page }))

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
		open.$on("click", () => {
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

export const showMajorRelease = (major: Release, others: Release[], onDismiss?: () => void): void => {
	document.querySelector(".btr-major-overlay")?.remove()

	const opener = document.activeElement as HTMLElement | null
	const overlay = html`<div
		class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop btr-major-overlay"
		data-state="open"
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="btr-major-title"
			class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-major"
			tabindex="-1"
		>
			<div class="btr-major-hero">
				<span class="btr-major-version" aria-hidden="true">${major.version.replace(/\.0$/, "")}</span>
				<div class="flex flex-col gap-xsmall">
					<span class="text-label-medium content-muted">What's new</span>
					<h2 id="btr-major-title" class="text-heading-medium content-default margin-none">
						ReBTRoblox ${major.version}
					</h2>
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
		</div>
	</div>`

	const dialog = overlay.$req<HTMLElement>("[role=dialog]")
	const chips = overlay.$req(".btr-major-chips")
	const body = overlay.$req(".btr-major-body")
	trapScroll(body)

	const close = () => {
		document.removeEventListener("keydown", onKey, true)
		leave(overlay)
		opener?.focus?.()
		onDismiss?.()
	}

	const onKey = (ev: KeyboardEvent) => {
		if (ev.key === "Escape") {
			ev.stopPropagation()
			close()
		}
	}

	for (const [name, notes] of sectionsOf(major, others)) {
		const section = html`<section class="btr-major-section">
			<h3 class="text-title-large content-default margin-none">${name}</h3>
			<ul class="btr-major-grid"></ul>
		</section>`

		section.$req("ul").append(...notes.map((note) => card(note, close)))
		body.append(section)

		const chip = html<HTMLButtonElement>`<button
			type="button"
			class="btr-major-chip text-label-medium radius-circle bg-shift-100 content-default"
		>
			${name}
		</button>`
		chip.$on("click", () =>
			body.scrollTo({ top: section.offsetTop - body.offsetTop, behavior: "smooth" }),
		)
		chips.append(chip)
	}

	const settings = button("Settings", false)
	const done = button("Got it", true)
	settings.$on("click", () => {
		close()
		openSettings("general")
	})
	done.$on("click", close)
	overlay.$req(".btr-major-actions").append(settings, done)

	overlay.$req(".btr-major-close").prepend(stateLayer())
	overlay.$req(".btr-major-close").$on("click", close)
	overlay.$on("mousedown", (ev: MouseEvent) => ev.target === overlay && close())
	document.addEventListener("keydown", onKey, true)

	document.body.append(overlay)
	dialog.focus()
}
