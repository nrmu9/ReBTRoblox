import { defineFeature } from "@/runtime/define"
import { expectFound } from "@/dev/health"
import { btrLocalStorage } from "@/platform/localStorage"
import { observe } from "@/dom/watch"
import { HOME_SECTIONS_KEY } from "@/features/home/rowKeys"
import { SETTINGS } from "@/platform/settings"

// Each kind is remembered the first time it shows, so new kinds can be hidden too.
const SECTIONS = ".friend-carousel-container, .sdui-feed-item-container"

/** A feed item that hasn't said what it is by then likely never will. */
const FILL_WAIT = 30e3

type KnownSections = Record<string, { example?: string }>

/** The same on every visit: Friends, or a feed item by its type. */
const sectionKey = (section: Element) => {
	if (section.classList.contains("friend-carousel-container")) {
		return "friends"
	}

	const type = expectFound("a Home feed item's kind", section.querySelector("[data-testid]"))?.getAttribute(
		"data-testid",
	)
	return type ? `feed:${type}` : null
}

const hiddenSections = (): Set<string> => {
	try {
		const list = JSON.parse(SETTINGS.get("home.hiddenSections") || "[]")
		return new Set(Array.isArray(list) ? list.map(String) : [])
	} catch {
		return new Set()
	}
}

/** Hides the Home sections picked in the settings, and learns which kinds there are to pick. */
export const homeSectionsFeature = defineFeature({
	id: "homeSections",
	pages: "home",
	run(ctx) {
		const sections = new Set<HTMLElement>()
		let hidden = hiddenSections()
		let known: KnownSections | null = null

		/** False until kind and example are known: a feed item fills in its title last. */
		const placeSection = (section: HTMLElement) => {
			const key = sectionKey(section)

			if (!key) {
				return false
			}

			section.classList.toggle("btr-home-section-hidden", hidden.has(key))

			known ??= btrLocalStorage.getItem<KnownSections>(HOME_SECTIONS_KEY) ?? {}
			const example =
				key === "friends"
					? undefined
					: expectFound(
							"a Home feed item's title",
							section.querySelector("[class*=heroUnitTitle], h2, h3"),
						)
							?.textContent?.trim()
							.slice(0, 60)

			if (!known[key] || (example && known[key].example !== example)) {
				// Merged with what other tabs wrote meanwhile.
				known = btrLocalStorage.getItem<KnownSections>(HOME_SECTIONS_KEY) ?? {}
				known[key] = example ? { example } : {}
				btrLocalStorage.setItem(HOME_SECTIONS_KEY, known)
			}

			return key === "friends" || !!example
		}

		ctx.watch<HTMLElement>(SECTIONS, (section) => {
			sections.add(section)

			// A feed item can arrive empty, and only says what it is once filled in.
			if (!placeSection(section)) {
				const stop = observe(
					section,
					{ childList: true, subtree: true },
					() => {
						if (placeSection(section)) {
							stop()
							clearTimeout(giveUp)
						}
					},
					{ signal: ctx.signal },
				)
				const giveUp = setTimeout(stop, FILL_WAIT)
			}
		})

		ctx.onSettingChange("home.hiddenSections", () => {
			hidden = hiddenSections()

			for (const section of sections) {
				if (section.isConnected) {
					placeSection(section)
				} else {
					sections.delete(section)
				}
			}
		})
	},
})
