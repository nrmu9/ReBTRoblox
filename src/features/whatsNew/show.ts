import { emit } from "@/dom/btrEvents"
import { trapScroll } from "@/dom/util"
import { html } from "@/dom/html"
import { leave } from "@/dom/leave"
import { toastArea } from "@/ui/toast"
import { NOTES } from "@/features/whatsNew/notes"
import { compareVersions } from "@/features/whatsNew/version"
import { showMajorRelease, type Release } from "@/features/whatsNew/whatsNewMajor"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { loadCSS } from "@/runtime/page"

// Loaded only when there is something to show, so the notes and their styles stay out of every page load.

const SHOWN = NOTES.filter((release) => release.notes.length)

/** Long enough for a stylesheet from the extension's own files, which never comes from the network. */
const STYLES_TIMEOUT = 1000

/** Shown once this settles, so the card and dialog never appear unstyled. */
export const styled = loadCSS("css/whatsnew.css", STYLES_TIMEOUT)

const notesBetween = (from: string, to: string) =>
	SHOWN.filter(
		(release) => compareVersions(release.version, from) > 0 && compareVersions(release.version, to) <= 0,
	)

let card: HTMLElement | null = null

const showReleases = (releases: Release[], onDismiss?: () => void): void => {
	card?.remove()
	card = null

	const first = releases[0]

	if (!first) {
		return
	}

	const major = releases.find((release) => release.headline)

	if (major) {
		showMajorRelease(
			major,
			releases.filter((release) => release !== major),
			onDismiss,
		)
		return
	}

	const newest = first.version
	card = html`<div class="btr-whatsnew" role="dialog" aria-labelledby="btr-whatsnew-title">
		<div class="btr-whatsnew-head">
			<span class="btr-whatsnew-heading">
				<span class="btr-whatsnew-badge">New</span>
				<strong id="btr-whatsnew-title">ReBTRoblox ${newest}</strong>
			</span>
			<button type="button" class="btr-whatsnew-close" aria-label="Close">
				<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
					<path
						d="M6 6l12 12M18 6L6 18"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
					/>
				</svg>
			</button>
		</div>
		<div class="btr-whatsnew-body"></div>
		<div class="btr-whatsnew-actions">
			<button type="button" class="btr-whatsnew-done">Got it</button>
		</div>
	</div>`

	trapScroll(card)
	const body = req(card, ".btr-whatsnew-body")

	for (const release of releases) {
		if (releases.length > 1) {
			body.append(html`<div class="btr-whatsnew-version">${release.version}</div>`)
		}

		const list = html`<ul class="btr-whatsnew-list"></ul>`

		for (const note of release.notes) {
			const item = html`<li>
				<strong>${note.title}</strong>
				<span>${note.text}</span>
			</li>`

			const page = note.page

			if (page) {
				const open = html`<button type="button" class="btr-whatsnew-open">Open in settings</button>`
				on(open, "click", () => {
					emit("btr-open-settings", page)
				})
				item.append(open)
			}

			list.append(item)
		}

		body.append(list)
	}

	const close = () => {
		leave(card)
		card = null
		onDismiss?.()
	}

	on(req(card, ".btr-whatsnew-close"), "click", close)
	on(req(card, ".btr-whatsnew-done"), "click", close)

	toastArea().prepend(card)
}

export const showCurrentNotes = (): void => {
	const version = chrome.runtime.getManifest().version
	// A build made before its version is bumped has no notes yet, so it shows the newest.
	const current = SHOWN.find((release) => compareVersions(release.version, version) <= 0) ?? SHOWN[0]

	if (current) {
		showReleases([current])
	}
}

export const showPending = (from: string, to: string, onDismiss: () => void): void =>
	showReleases(notesBetween(from, to), onDismiss)

export const hideNotes = (): void => {
	leave(card)
	card = null
}

/** Dev builds: everything since a version, or just the newest. */
export const showSince = (from: string | null): void => {
	const latest = SHOWN[0]
	showReleases(latest && from ? notesBetween(from, latest.version) : SHOWN.slice(0, 1))
}
