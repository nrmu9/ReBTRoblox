import { defineFeature } from "@/runtime/define"
import { isId } from "@/platform/pageInput"
import { watch } from "@/dom/watch"
import { groupHiddenGames, userHiddenGames } from "@/features/hiddenGames/lists"
import { groupSection, nativeProfileSection, profileSection } from "@/features/hiddenGames/section"

// A community's About tab: under its Experiences, or where they would be.
const GROUP_ABOUT = "[group-about] .rbx-tab-content"

const placeInAbout = (content: Element, section: HTMLElement) => {
	const games = content.querySelector("group-games")

	const before = games ? null : content.querySelector(":scope > group-payouts, :scope > .clearfix")

	if (games) {
		games.after(section)
	} else if (before) {
		before.before(section)
	} else {
		content.append(section)
	}
}

export const showGroupHiddenGames = (groupId: number, signal: AbortSignal): void => {
	const hidden = groupHiddenGames(groupId)

	// Going to another community can keep the same tab on the page.
	signal.addEventListener(
		"abort",
		() => document.querySelectorAll(".btr-hidden-games").forEach((x) => x.remove()),
		{
			once: true,
		},
	)

	// The tab is drawn again each time you come back to it.
	watch(
		GROUP_ABOUT,
		(content) => {
			void hidden.then((ids) => {
				if (
					!ids?.length ||
					signal.aborted ||
					!content.isConnected ||
					content.querySelector(".btr-hidden-games")
				) {
					return
				}

				placeInAbout(content, groupSection(ids))
			})
		},
		{ signal },
	)

	// Experiences can be drawn after the tab, and the section follows them.
	watch(
		`${GROUP_ABOUT} group-games`,
		(games) => {
			const section = games.closest(".rbx-tab-content")?.querySelector(".btr-hidden-games")

			if (section && games.nextElementSibling !== section) {
				games.after(section)
			}
		},
		{ signal },
	)
}

export const groupHiddenGamesFeature = defineFeature({
	id: "groupHiddenGames",
	settings: ["groups.enabled", "groups.hiddenGames"],
	pages: "groups",
	run({ params, signal }) {
		const groupId = Number(params[0])

		if (isId(groupId)) {
			showGroupHiddenGames(groupId, signal)
		}
	},
})

// A profile in ReBTRoblox's layout: under its Experiences.
const BTR_PROFILE_GAMES = ".btr-profile-games"

// Roblox's own profile: under its Games, or under what you're wearing when it has none.
const NATIVE_PROFILE = ".profile-platform-container .profile-content"
const NATIVE_ANCHORS = ":scope > .profile-experiences, :scope > .profile-currently-wearing"

const NATIVE_TILE = `${NATIVE_PROFILE} > :is(.profile-experiences, .profile-favorite-experiences) [data-testid=game-tile]`
const TILE_WIDTH = "--btr-tile-width"

// Roblox sizes its carousel tiles in script, so the grid copies their width (css/profile.css).
const matchTileWidth = (signal: AbortSignal) => {
	const sizes = new ResizeObserver((entries) => {
		for (const entry of entries) {
			const width = entry.borderBoxSize[0]?.inlineSize
			const content = entry.target.closest<HTMLElement>(NATIVE_PROFILE)

			if (width && content) {
				content.style.setProperty(TILE_WIDTH, `${width}px`)
			}
		}
	})

	signal.addEventListener(
		"abort",
		() => {
			sizes.disconnect()
			document
				.querySelectorAll<HTMLElement>(NATIVE_PROFILE)
				.forEach((x) => x.style.removeProperty(TILE_WIDTH))
		},
		{ once: true },
	)

	watch(NATIVE_TILE, (tile) => sizes.observe(tile), { signal })
}

const placeInNativeProfile = (content: Element, section: Element) => {
	const anchor =
		content.querySelector(":scope > .profile-experiences") ?? content.querySelector(NATIVE_ANCHORS)

	if (anchor) {
		if (anchor.nextElementSibling !== section) {
			anchor.after(section)
		}
	} else if (!section.isConnected) {
		content.prepend(section)
	}
}

export const showProfileHiddenGames = (userId: number, signal: AbortSignal): void => {
	const hidden = userHiddenGames(userId)
	const SECTIONS = ".btr-profile-hidden-games, .btr-native-hidden-games"

	signal.addEventListener("abort", () => document.querySelectorAll(SECTIONS).forEach((x) => x.remove()), {
		once: true,
	})

	void hidden.then((list) => {
		if (list?.length && !signal.aborted) {
			matchTileWidth(signal)
		}
	})

	watch(
		BTR_PROFILE_GAMES,
		(games) => {
			void hidden.then((list) => {
				if (
					!list?.length ||
					signal.aborted ||
					!games.isConnected ||
					games.parentElement?.querySelector(SECTIONS)
				) {
					return
				}

				games.after(profileSection(list))
			})
		},
		{ signal },
	)

	watch(
		NATIVE_PROFILE,
		(content) => {
			void hidden.then((list) => {
				// ReBTRoblox's layout keeps Roblox's hidden on the page.
				if (
					!list?.length ||
					signal.aborted ||
					!content.isConnected ||
					content.querySelector(SECTIONS) ||
					document.body.classList.contains("btr-profile")
				) {
					return
				}

				placeInNativeProfile(content, nativeProfileSection(list))
			})
		},
		{ signal },
	)

	// Roblox draws the profile's sections one by one, and Games can come after ours.
	watch(
		`${NATIVE_PROFILE} > :is(.profile-experiences, .profile-currently-wearing)`,
		(anchor) => {
			const content = anchor.parentElement
			const section = content?.querySelector(":scope > .btr-native-hidden-games")

			if (content && section) {
				placeInNativeProfile(content, section)
			}
		},
		{ signal },
	)
}

// In either profile layout.
export const profileHiddenGamesFeature = defineFeature({
	id: "profileHiddenGames",
	settings: "profile.hiddenGames",
	pages: "profile",
	run({ params, signal }) {
		const userId = Number(params[0])

		if (isId(userId)) {
			showProfileHiddenGames(userId, signal)
		}
	},
})
