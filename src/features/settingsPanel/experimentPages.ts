import { btrLocalStorage } from "@/platform/localStorage"

const PAGES_KEY = "experimentPages"
const SAVE_DELAY = 2000

type ExperimentPages = Record<string, string>

const readPages = (): ExperimentPages => btrLocalStorage.getItem(PAGES_KEY) ?? {}

let pages: ExperimentPages | null = null
let saveTimer: ReturnType<typeof setTimeout> | undefined

const savePages = () => {
	pages = { ...readPages(), ...pages }
	btrLocalStorage.setItem(PAGES_KEY, pages)
}

// Called hundreds of times per page, so writes are batched.
export const recordExperimentPage = (experiment: string): void => {
	pages ??= readPages()

	if (pages[experiment]) {
		return
	}

	// Ids become … and the name slug after an id is dropped, as in /games/… and /users/…/profile.
	pages[experiment] = location.pathname
		.split("/")
		.map((part) => (/^\d+$/.test(part) ? "…" : part))
		.filter((part, i, all) => all[i - 1] !== "…" || /^[a-z]+$/.test(part))
		.join("/")

	clearTimeout(saveTimer)
	saveTimer = setTimeout(savePages, SAVE_DELAY)
}

export const getExperimentPage = (experiment: string): string | null =>
	(pages ??= readPages())[experiment] ?? null
