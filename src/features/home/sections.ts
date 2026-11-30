import { defineFeature } from "@/runtime/define"
import { expectFound } from "@/dev/health"
import { btrLocalStorage } from "@/platform/localStorage"
import { observe } from "@/dom/watch"
import { HOME_SECTIONS_KEY } from "@/features/home/rowKeys"
import { SETTINGS } from "@/platform/settings"

// Each kind is remembered the first time it shows, so new kinds can be hidden too.
const SECTIONS = ".friend-carousel-container, .sdui-feed-item-container"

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

const hiddenSections = (): string[] => {
	try {
		const list = JSON.parse(SETTINGS.get("home.hiddenSections") || "[]")
		return Array.isArray(list) ? list.map(String) : []
	} catch {
		return []
	}
}

/** False until kind and example are known: a feed item fills in its title last. */
const placeSection = (section: HTMLElement) => {
	const key = sectionKey(section)

	if (!key) {
		return false
	}

	section.classList.toggle("btr-home-section-hidden", hiddenSections().includes(key))

	const known = btrLocalStorage.getItem<Record<string, { example?: string }>>(HOME_SECTIONS_KEY) ?? {}
	const example =
		key === "friends"
			? undefined
			: expectFound("a Home feed item's title", section.querySelector("[class*=heroUnitTitle], h2, h3"))
					?.textContent?.trim()
					.slice(0, 60)

	if (!known[key] || (example && known[key].example !== example)) {
		known[key] = example ? { example } : {}
		btrLocalStorage.setItem(HOME_SECTIONS_KEY, known)
	}

	return key === "friends" || !!example
}

/** Hides the Home sections picked in the settings, and learns which kinds there are to pick. */
export const homeSectionsFeature = defineFeature({
	id: "homeSections",
	pages: "home",
	run(ctx) {
		const sections = new Set<HTMLElement>()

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
						}
					},
					{ signal: ctx.signal },
				)
			}
		})

		ctx.onSettingChange("home.hiddenSections", () => {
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
