import { defineFeature } from "@/runtime/define"
import { isId } from "@/platform/pageInput"
import { watch } from "@/dom/watch"
import {
	groupHiddenGames,
	storedUserHiddenGames,
	userHiddenGames,
	type HiddenGame,
} from "@/features/hiddenGames/lists"
import {
	groupSection,
	nativeProfileSection,
	preloadHiddenGames,
	profileSection,
} from "@/features/hiddenGames/section"
import { type GroupId, toGroupId, toUserId, type UserId } from "@/api/ids"

// The section goes under Experiences on a community's About tab, or where they would be.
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

const QUIET_FOR = 300
const LONGEST_UNSETTLED = 4000
// The community's header, still loading above the tab.
const HEADER_LOADING = ".group-profile-header .MuiSkeleton-root"

/** Waits for the page to draw its own parts of the tab. Each would push ours down. */
const settled = (content: Element, signal: AbortSignal): Promise<void> =>
	new Promise((resolve) => {
		const done = () => {
			clearTimeout(quiet)
			clearTimeout(last)
			sizes.disconnect()
			resolve()
		}

		const whenQuiet = () => {
			if (document.querySelector(HEADER_LOADING)) {
				quiet = setTimeout(whenQuiet, QUIET_FOR)
			} else {
				done()
			}
		}

		let quiet = setTimeout(whenQuiet, QUIET_FOR)
		const last = setTimeout(done, LONGEST_UNSETTLED)
		const sizes = new ResizeObserver(() => {
			clearTimeout(quiet)
			quiet = setTimeout(whenQuiet, QUIET_FOR)
		})

		sizes.observe(content)
		signal.addEventListener("abort", done, { once: true })
	})

export const showGroupHiddenGames = (groupId: GroupId, signal: AbortSignal): void => {
	const hidden = groupHiddenGames(groupId, signal)

	// Going to another community can keep the same tab on the page.
	signal.addEventListener(
		"abort",
		() => document.querySelectorAll(".btr-hidden-games").forEach((x) => x.remove()),
		{
			once: true,
		},
	)

	// The tab is redrawn each time it's revisited.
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

				void settled(content, signal).then(() => {
					if (
						!signal.aborted &&
						content.isConnected &&
						!content.querySelector(".btr-hidden-games")
					) {
						placeInAbout(content, groupSection(ids))
					}
				})
			})
		},
		{ signal },
	)

	// Experiences can be drawn after the tab. The section moves to follow them.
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
		const groupId = toGroupId(Number(params[0]))

		if (isId(groupId)) {
			showGroupHiddenGames(groupId, signal)
		}
	},
})

// In ReBTRoblox's profile layout the section goes under Experiences.
const BTR_PROFILE_GAMES = ".btr-profile-games"

// On Roblox's own profile it goes under Games, or under Currently Wearing when there are none.
const NATIVE_PROFILE = ".profile-platform-container .profile-content"
const NATIVE_ANCHORS = ":scope > .profile-experiences, :scope > .profile-currently-wearing"

const NATIVE_TILE = `${NATIVE_PROFILE} > :is(.profile-experiences, .profile-favorite-experiences) [data-testid=game-tile]`
const TILE_WIDTH = "--btr-tile-width"

// Roblox sizes its carousel tiles in script. The grid in css/profile.css copies their width.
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

/** Folds away a section that turned out empty. */
const collapse = (section: HTMLElement) => {
	if (document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) {
		section.remove()
		return
	}

	section.style.boxSizing = "border-box"
	section.style.overflow = "hidden"

	const folding = section.animate(
		[
			{ height: `${section.offsetHeight}px` },
			{ height: "0px", paddingBottom: "0px", marginBottom: "0px", opacity: 0 },
		],
		{ duration: 200, easing: "ease-out" },
	)

	folding.onfinish = folding.oncancel = () => section.remove()
}

export const showProfileHiddenGames = (userId: UserId, signal: AbortSignal): void => {
	const SECTIONS = ".btr-profile-hidden-games, .btr-native-hidden-games"

	// Undefined until the list is read.
	let known: HiddenGame[] | undefined = storedUserHiddenGames(userId)

	if (known) {
		preloadHiddenGames(known)
	}

	// Up to 40 requests, so it waits until the section is near.
	let start = () => {}
	const listed = new Promise<HiddenGame[] | null>((resolve) => {
		start = () =>
			resolve(
				userHiddenGames(userId, signal).then((list) => {
					known = list ?? []
					preloadHiddenGames(known)
					return list
				}),
			)
	})

	const near = new IntersectionObserver(
		(entries) => {
			if (entries.some((entry) => entry.isIntersecting)) {
				near.disconnect()
				start()
			}
		},
		{ rootMargin: "800px 0px" },
	)

	signal.addEventListener("abort", () => document.querySelectorAll(SECTIONS).forEach((x) => x.remove()), {
		once: true,
	})

	signal.addEventListener("abort", () => near.disconnect(), { once: true })
	matchTileWidth(signal)

	// Like the page's own sections, it holds a row's place while the list loads.
	const mount = (
		put: (section: HTMLElement) => void,
		build: (games: HiddenGame[] | null) => HTMLElement,
	) => {
		if (known) {
			if (known.length) {
				put(build(known))
			}

			return
		}

		const loading = build(null)
		put(loading)
		near.observe(loading)

		void listed.then((list) => {
			if (!loading.isConnected || signal.aborted) {
				return
			}

			if (list?.length) {
				loading.replaceWith(build(list))
			} else {
				collapse(loading)
			}
		})
	}

	watch(
		BTR_PROFILE_GAMES,
		(games) => {
			if (!signal.aborted && !games.parentElement?.querySelector(SECTIONS)) {
				mount((section) => games.after(section), profileSection)
			}
		},
		{ signal },
	)

	// Not before Roblox draws its sections, or they would push it down.
	const placeNative = (content: Element) => {
		const anchor =
			content.querySelector(":scope > .profile-experiences") ?? content.querySelector(NATIVE_ANCHORS)
		const section = content.querySelector(":scope > .btr-native-hidden-games")

		// ReBTRoblox's layout keeps Roblox's profile hidden on the page.
		if (!anchor || signal.aborted || document.body.classList.contains("btr-profile")) {
			return
		}

		if (section) {
			if (anchor.nextElementSibling !== section) {
				anchor.after(section)
			}
		} else {
			mount((added) => anchor.after(added), nativeProfileSection)
		}
	}

	watch(NATIVE_PROFILE, placeNative, { signal })

	// Roblox draws the profile's sections one by one. Games can come after ours.
	watch(
		`${NATIVE_PROFILE} > :is(.profile-experiences, .profile-currently-wearing)`,
		(anchor) => {
			if (anchor.parentElement) {
				placeNative(anchor.parentElement)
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
		const userId = toUserId(Number(params[0]))

		if (isId(userId)) {
			showProfileHiddenGames(userId, signal)
		}
	},
})
