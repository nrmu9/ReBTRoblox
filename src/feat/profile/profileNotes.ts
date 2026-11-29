import { STORAGE } from "@/core/env"
import { watch } from "@/core/watch"
import { html } from "@/core/html"
import { addProfileMenuItem } from "@/feat/profile/profileMenu"
import { MAX_NOTE_LENGTH, normalizeNote, type NoteBook } from "@/feat/profile/noteBook"

// Kept on this device only: not a setting, so it never syncs and never reaches the page.
const NOTES_KEY = "profileNotes"

const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-medium height-1000 padding-x-medium"
const PILL =
	"relative clip group/interactable focus-visible:outline-focus cursor-pointer flex justify-center items-center radius-circle stroke-none padding-left-medium padding-right-medium height-800 text-label-medium bg-shift-300 content-action-utility gap-xsmall"
const STATE_LAYER =
	"absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"

const readBook = (): Promise<NoteBook> =>
	new Promise((resolve) =>
		STORAGE.get(NOTES_KEY, (data) => {
			const book = data?.[NOTES_KEY]
			resolve(book && typeof book === "object" && !Array.isArray(book) ? (book as NoteBook) : {})
		}),
	)

export const getNote = async (userId: number): Promise<string> =>
	normalizeNote((await readBook())[userId]?.text)

export const setNote = async (userId: number, text: string): Promise<void> => {
	const book = { ...(await readBook()) }
	const note = normalizeNote(text)

	if (note) {
		book[userId] = { text: note, at: Date.now() }
	} else {
		delete book[userId]
	}

	await new Promise<void>((resolve) => STORAGE.set({ [NOTES_KEY]: book }, () => resolve()))
}

const stateLayer = () => html`<div aria-hidden="true" class="${STATE_LAYER}"></div>`

const editNote = (userId: number, name: string, current: string) => {
	const overlay = html`<div
		class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop btr-note-overlay"
		data-state="open"
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="btr-note-title"
			class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-note-dialog"
			data-size="Medium"
			tabindex="-1"
		>
			<div class="absolute foundation-web-dialog-close-container">
				<button
					type="button"
					class="foundation-web-close-affordance flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus bg-over-media-100 padding-small radius-circle btr-note-close"
					aria-label="Close"
				>
					<span class="icon icon-regular-x size-[var(--icon-size-medium)]"></span>
				</button>
			</div>
			<div class="padding-x-xlarge padding-top-xlarge padding-bottom-large flex flex-col gap-medium">
				<h2 id="btr-note-title" class="text-heading-small margin-none">Note about ${name}</h2>
				<p class="text-body-medium content-muted margin-none">
					Only you can see this. It stays in this browser and is never sent anywhere.
				</p>
				<textarea
					class="btr-note-input radius-medium bg-shift-100 text-body-medium content-default"
					rows="4"
					maxlength="${MAX_NOTE_LENGTH}"
					placeholder="Write a note"
					aria-label="Note"
				></textarea>
			</div>
			<div class="padding-x-xlarge padding-bottom-xlarge flex flex-row gap-small btr-note-actions">
				<button
					type="button"
					class="${BUTTON} bg-action-standard content-system-alert btr-note-delete"
					hidden
				>
					<span class="text-truncate-end text-no-wrap">Delete</span>
				</button>
				<button
					type="button"
					class="${BUTTON} bg-action-standard content-action-standard btr-note-cancel"
				>
					<span class="text-truncate-end text-no-wrap">Cancel</span>
				</button>
				<button
					type="button"
					class="${BUTTON} bg-action-emphasis content-action-emphasis btr-note-save"
				>
					<span class="text-truncate-end text-no-wrap">Save</span>
				</button>
			</div>
		</div>
	</div>`

	overlay.$findAll("button").forEach((button) => button.prepend(stateLayer()))

	const input = overlay.$req<HTMLTextAreaElement>(".btr-note-input")
	input.value = current

	const close = () => {
		document.removeEventListener("keydown", onKey, true)
		overlay.remove()
	}

	const save = async (text = input.value) => {
		await setNote(userId, text)
		close()
	}

	const remove = overlay.$req<HTMLButtonElement>(".btr-note-delete")
	remove.hidden = !current
	remove.$on("click", () => save(""))

	const onKey = (event: KeyboardEvent) => {
		if (event.key === "Escape") {
			event.stopPropagation()
			close()
		} else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
			event.preventDefault()
			void save()
		}
	}

	overlay.$on("click", (event: MouseEvent) => event.target === overlay && close())
	overlay.$req(".btr-note-close").$on("click", close)
	overlay.$req(".btr-note-cancel").$on("click", close)
	overlay.$req(".btr-note-save").$on("click", () => save())
	document.addEventListener("keydown", onKey, true)

	document.body.append(overlay)
	input.focus()
	input.setSelectionRange(input.value.length, input.value.length)
}

const headerName = () =>
	document.querySelector("#profile-header-title-container-name")?.textContent?.trim() || "this user"

export const initProfileNotes = async (userId: number, signal: AbortSignal): Promise<void> => {
	let note = await getNote(userId)

	if (signal.aborted) {
		return
	}

	const pills = new Set<HTMLElement>()

	const showPill = (pill: HTMLElement) => {
		pill.hidden = !note
		pill.title = note
		pill.$req(".btr-note-text").textContent = note
	}

	addProfileMenuItem(
		userId,
		{
			key: "note",
			label: () => (note ? "Edit note" : "Add note"),
			run: () => editNote(userId, headerName(), note),
		},
		signal,
	)

	// Beside the friend and follower counts, found by where the first one leads.
	watch(
		'.user-profile-header a[href*="#!/friends"]',
		(link) => {
			const row = link.parentElement

			if (!row || row.querySelector(":scope > .btr-note-pill")) {
				return
			}

			const pill = html`<button type="button" class="${PILL} btr-note-pill" aria-label="Your note">
				<span class="btr-glyph btr-glyph-note" aria-hidden="true"></span>
				<span class="btr-note-text text-no-wrap text-truncate-end"></span>
			</button>`
			pill.prepend(stateLayer())
			pill.$on("click", () => editNote(userId, headerName(), note))

			pills.add(pill)
			showPill(pill)
			row.append(pill)
		},
		{ signal },
	)

	// Also follows edits made in other tabs.
	const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area === "local" && changes[NOTES_KEY]) {
			const book = changes[NOTES_KEY].newValue as NoteBook | undefined
			note = normalizeNote(book?.[userId]?.text)
			pills.forEach(showPill)
		}
	}

	chrome.storage.onChanged.addListener(onChanged)
	signal.addEventListener("abort", () => {
		chrome.storage.onChanged.removeListener(onChanged)
		pills.forEach((pill) => pill.remove())
	})
}
