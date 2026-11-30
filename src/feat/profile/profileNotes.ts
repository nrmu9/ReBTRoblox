import { STORAGE } from "@/core/env"
import { watch } from "@/core/watch"
import { html } from "@/core/html"
import { addProfileMenuItem } from "@/feat/profile/profileMenu"
import { MAX_NOTE_LENGTH, normalizeNote, type NoteBook } from "@/feat/profile/noteBook"
import { button } from "@/ui/button"
import { chip, setChipLabel } from "@/ui/chip"
import { dialog } from "@/ui/dialog"

// Kept on this device only: not a setting, so it never syncs and never reaches the page.
const NOTES_KEY = "profileNotes"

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

const editNote = (userId: number, name: string, current: string) => {
	const input = html<HTMLTextAreaElement>`<textarea
		class="btr-note-input radius-medium bg-shift-100 text-body-medium content-default"
		rows="4"
		maxlength="${MAX_NOTE_LENGTH}"
		placeholder="Write a note"
		aria-label="Note"
	></textarea>`
	input.value = current

	const save = async (text = input.value) => {
		await setNote(userId, text)
		void shown.close()
	}

	const remove = button({ label: "Delete", variant: "alertText", onClick: () => void save("") })
	remove.hidden = !current

	const shown = dialog({
		title: `Note about ${name}`,
		body: [
			html`<p class="text-body-medium content-muted margin-none">
				Only you can see this. It stays in this browser and is never sent anywhere.
			</p>`,
			input,
		],
		actions: [
			remove,
			button({ label: "Cancel", onClick: () => void shown.close() }),
			button({ label: "Save", variant: "emphasis", onClick: () => void save() }),
		],
		bottom: "large",
		size: "medium",
		className: "btr-note-dialog",
		overlayClass: "btr-note-overlay",
		initialFocus: input,
	})

	shown.actions!.classList.add("btr-note-actions")
	input.setSelectionRange(input.value.length, input.value.length)

	shown.content.$on("keydown", (event: KeyboardEvent) => {
		if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
			event.preventDefault()
			void save()
		}
	})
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
		setChipLabel(pill, note)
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

			const pill = chip({
				label: "",
				leading: html`<span class="btr-glyph btr-glyph-note" aria-hidden="true"></span>`,
				className: "btr-note-pill",
				onClick: () => editNote(userId, headerName(), note),
			})
			pill.setAttribute("aria-label", "Your note")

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
