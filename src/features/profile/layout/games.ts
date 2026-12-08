import { heldSpace, keepSpace } from "@/dom/holdSpace"
import { api, orNull, succeeded } from "@/api"
import { confirm } from "@/ui/dialog"
import { toast } from "@/ui/toast"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { formatNumber, formatUrlName } from "@/util"
import { componentOf, waitForComponent } from "@/features/profile/profileData"
import { field, isId, type WithId } from "@/api/check"
import type { GameDetails } from "@/api/endpoints/games"
import type { Layout } from "@/features/profile/layout/types"
import { createPager } from "@/ui/pager"
import { button, iconButton } from "@/ui/button"
import { closeMenu, menu, menuItem, menuLink } from "@/ui/menu"
import { spinner } from "@/ui/spinner"
import { addShowMore } from "@/features/profile/layout/about"
import { EMPTY_NOTE, STAT_LABEL, STAT_VALUE } from "@/features/profile/layout/template"
import { loggedInUserPromise } from "@/runtime/user"
import { gameShots, games as gameCache, places, thumbnails } from "@/api/cache"
import { STATE_LAYER } from "@/ui/stateLayer"
import { on } from "@/dom/events"
import { req, find } from "@/dom/query"

const PAGE_SIZE = 5
const OPEN_SECONDS = 0.25

/** How long the page usually takes to send Experiences. After that it's fetched. */
const LISTED_WAIT = 4000
// Their height with a game open, so the next profile can hold the space.
const HELD_AS = "profileGames"
const SETTLED_AFTER = 2000

const PROHIBITED_REASONS: Record<string, string> = {
	UniverseDoesNotHaveARootPlace: "This game has no start place",
	UniverseRootPlaceIsNotActive: "This game is not active",
	InsufficientPermissionFriendsOnly: "This game is friends only",
	InsufficientPermissionGroupOnly: "Community members only",
	UnderReview: "This game is under moderation review",
	PlaceHasNoPublishedVersion: "This place has no published version",
	ContextualPlayabilityUnrated: "This game is unrated, so it can't be played",
}

const gameItem = () => {
	const item = html` <div class="btr-game">
		<div class="btr-game-button clip group/interactable">
			<div class="${STATE_LAYER}"></div>
			<span class="btr-game-title text-title-medium content-emphasis shimmer">&nbsp;</span>
		</div>
		<div class="btr-game-content" style="max-height:0">
			<a class="btr-game-thumb-container" href="#">
				<img class="btr-game-thumb" />
				<img class="btr-game-icon" />
			</a>
			<div class="btr-game-desc text-body-medium content-default">
				<span class="btr-game-desc-content"></span>
			</div>
			<div class="btr-game-info">
				<div class="btr-game-playbutton-container content-muted"></div>
				<div class="btr-game-stats">
					<div class="btr-game-stat">
						<div class="${STAT_LABEL}">Playing</div>
						<div class="${STAT_VALUE} slide-item-members-count">&nbsp;</div>
					</div>
					<div class="btr-game-stat">
						<div class="${STAT_LABEL}">Visits</div>
						<div class="${STAT_VALUE} slide-item-visits">&nbsp;</div>
					</div>
				</div>
			</div>
		</div>
	</div>`

	req(item, ".btr-game-playbutton-container").append(spinner(24))
	return item
}

const removeFromProfile = async (item: HTMLElement, placeId: number, name: string) => {
	const sure = await confirm({
		title: "Remove from profile?",
		text: `${name} will no longer be listed on your profile.`,
		confirm: "Remove",
		destructive: true,
	})

	if (!sure) {
		return
	}

	if (await succeeded(api.inventory.removeFromCollection({ itemType: "asset", id: placeId }))) {
		item.remove()
		toast({ text: `Removed ${name} from your profile` })
	} else {
		toast({ text: "Couldn't remove it from your profile. Try again later.", tone: "alert" })
	}
}

const ownerMenuItems = (item: HTMLElement, universeId: number, placeId: number, name: string) => {
	const dashboard = `https://create.roblox.com/dashboard/creations/experiences/${universeId}`

	return [
		menuItem({
			label: "Edit",
			onSelect: () => {
				closeMenu()
				injectScript.call("profileEditPlace", universeId, placeId)
			},
		}),
		menuLink({ label: "View Analytics", href: `${dashboard}/overview` }),
		menuLink({ label: "Promote this Experience", href: "https://advertise.roblox.com/" }),
		menuLink({ label: "Configure this Place", href: `${dashboard}/places/${placeId}/configure` }),
		menuLink({ label: "Configure this Experience", href: `${dashboard}/configure` }),
		menuLink({ label: "Configure Localization", href: `${dashboard}/localization` }),
		menuItem({
			label: "Remove from Profile",
			alert: true,
			onSelect: () => {
				closeMenu()
				void removeFromProfile(item, placeId, name)
			},
		}),
	]
}

/** The owner's ... over an experience's title, as on Roblox's server rows. */
const ownerMenu = (item: HTMLElement, universeId: number, placeId: number, name: string) => {
	const more = iconButton({
		icon: "regular-three-dots-horizontal",
		label: "More options",
		size: "small",
		className: "btr-game-more",
	})
	more.setAttribute("aria-haspopup", "menu")
	more.setAttribute("aria-expanded", "false")

	on(more, "click", (ev) => {
		ev.preventDefault()
		ev.stopPropagation()

		if (more.getAttribute("aria-expanded") === "true") {
			closeMenu()
		} else {
			menu(more, ownerMenuItems(item, universeId, placeId, name), { label: "Experience" })
		}
	})

	return more
}

const playButton = (placeId: number) => {
	const play = button({ label: "Play", variant: "emphasis", className: "btr-game-playbutton" })
	play.dataset["placeid"] = String(placeId)
	return play
}

// Not disabled, which would hide the reason in its title from the pointer.
const unavailableButton = (reason: string) => {
	const unavailable = button({
		label: "Unavailable",
		icon: "regular-circle-slash",
		className: "btr-place-prohibited",
	})
	unavailable.title = reason
	unavailable.setAttribute("aria-disabled", "true")
	unavailable.classList.replace("cursor-pointer", "opacity-[0.5]")
	return unavailable
}

const transition = (item: HTMLElement, open: boolean, instant = false) => {
	const content = req<HTMLElement & { _timeout?: ReturnType<typeof setTimeout> }>(item, ".btr-game-content")
	const height = content.scrollHeight

	if (content._timeout) {
		clearTimeout(content._timeout)
	}

	if (instant) {
		content.style.transition = ""
		content.style.maxHeight = open ? "none" : "0px"
	} else {
		content.style.maxHeight = `${height}px`
		content.style.transition = `max-height ${OPEN_SECONDS}s ease`

		if (open) {
			content._timeout = setTimeout(() => (content.style.maxHeight = "none"), OPEN_SECONDS * 1e3)
		} else {
			content._timeout = setTimeout(() => (content.style.maxHeight = "0px"), 0)
		}
	}
}

/** Fills one experience as its details come in. */
const fillItem = async (item: HTMLElement, userId: number, universeId: number, gameDetails: GameDetails) => {
	const placeId = gameDetails.rootPlaceId

	req<HTMLAnchorElement>(item, ".btr-game-thumb-container").href =
		`https://www.roblox.com/games/${placeId}/${formatUrlName(gameDetails.name)}`
	req(item, ".btr-game-title").textContent = gameDetails.name
	req(item, ".btr-game-title").classList.remove("shimmer")

	void loggedInUserPromise.then((loggedInUser) => {
		if (userId === loggedInUser) {
			item.prepend(ownerMenu(item, universeId, placeId, gameDetails.name))
		}
	})

	req(item, ".slide-item-members-count").textContent = formatNumber(String(gameDetails.playing))
	req(item, ".slide-item-visits").textContent = formatNumber(String(gameDetails.visits))

	void thumbnails.lookup({ type: "PlaceIcon", id: placeId, size: "150x150" }).then((thumb) => {
		const url = thumb?.imageUrl

		if (url) {
			req<HTMLImageElement>(item, ".btr-game-icon").src = url
		}
	})

	const placeDetails = await places.get(placeId)

	const desc = req(item, ".btr-game-desc-content")
	desc.textContent = placeDetails?.description || gameDetails.description || "This game has no description"

	// By selector, as chrome cannot hand an element to the page.
	desc.dataset["btrLinkify"] = String(placeId)
	injectScript.call("linkify", `[data-btr-linkify="${placeId}"]`)

	addShowMore(desc)

	req(item, ".btr-game-playbutton-container").replaceChildren(
		!placeDetails || placeDetails.isPlayable
			? playButton(placeId)
			: unavailableButton(
					PROHIBITED_REASONS[placeDetails.reasonProhibited] || placeDetails.reasonProhibited,
				),
	)
}

/** Dataset numbers of the closest match to a click, as the buttons are drawn again per page. */
const clicked = (ev: Event, selector: string) =>
	(ev.target as Element | null)?.closest?.<HTMLElement>(selector)?.dataset ?? null

/** Their experiences, both those added to the profile and every public one, five to a page. */
export const initGames = async (
	{ ctx, root, userId, profileId }: Layout,
	games: Promise<readonly WithId[] | null>,
): Promise<void> => {
	const content = req<HTMLElement>(root, ".btr-profile-games > .btr-games-content")

	// Known well before the rest, so their place is held and their details are on the way.
	void games.then((list) => {
		if (list?.length && !find(content, ".btr-game")) {
			content.style.minHeight = `${heldSpace(HELD_AS)}px`

			for (const game of list.slice(0, PAGE_SIZE)) {
				void gameCache.get(game.id).catch(() => {})
			}

			void gameShots(list[0]!.id, "768x432")
		}
	})

	// Experiences has the games added to the profile. Roblox doesn't always send it.
	const listed =
		(await waitForComponent(profileId, "Experiences", { timeout: LISTED_WAIT })) ??
		(await orNull(api.profiles.components({ userId, components: ["Experiences"] })))

	const listedIds = field(componentOf(listed, "Experiences"), "experiences")
	const publicGames = await games

	const listedExperiences: { universeId: number }[] = [
		...new Set<number>(
			[
				...(Array.isArray(listedIds) ? listedIds : []).map((experience) =>
					field(experience, "universeId"),
				),
				...(publicGames ?? []).map((game) => game.id),
			].filter(isId),
		),
	].map((universeId) => ({ universeId }))

	// Asked for first, as Roblox can leave any of them out of its answer.
	const details = new Map<number, GameDetails>()

	await Promise.all(
		listedExperiences.map(({ universeId }) =>
			gameCache
				.get(universeId)
				.then((game) => {
					if (game) {
						details.set(universeId, game)
					}
				})
				.catch(() => {}),
		),
	)

	const experiences = listedExperiences.filter(({ universeId }) => details.has(universeId))

	if (!experiences.length) {
		content.style.minHeight = ""
		content.replaceChildren(
			// A failed list says nothing about whether they have any.
			listedExperiences.length || publicGames === null
				? html`<div class="${EMPTY_NOTE}">Couldn't load their experiences</div>`
				: html`<div class="${EMPTY_NOTE}">
						<span class="btr-no-games">This user has no experiences</span
						><span class="btr-no-public-games">No public experiences</span>
					</div>`,
		)
		return
	}

	const items: HTMLElement[] = []

	const select = (item: HTMLElement, instant = false) => {
		const prev = find(content, ".selected")
		if (prev === item) {
			return
		}

		prev?.classList.remove("selected")
		item.classList.add("selected")

		if (prev) {
			transition(prev, false, instant)
		}
		transition(item, true, instant)
	}

	const pager = createPager({ onPage: loadPage })

	content.after(pager.element)

	function loadPage(page: number) {
		pager.setPage(page)

		for (const [index, obj] of items.entries()) {
			obj.style.display = Math.floor(index / PAGE_SIZE) + 1 === page ? "" : "none"
		}

		const first = items[(page - 1) * PAGE_SIZE]

		if (first) {
			select(first, true)
		}
	}

	pager.setPages(Math.floor((experiences.length - 1) / PAGE_SIZE) + 1)

	for (const { universeId } of experiences) {
		const index = items.length
		const item = gameItem()

		item.style.display = index < PAGE_SIZE ? "" : "none"

		on(req(item, ".btr-game-button"), "click", () => select(item))
		if (index === 0) {
			select(item, true)
		}

		find(content, ">.btr-loading")?.remove()
		item.classList.add("visible")

		void gameShots(universeId, "768x432").then((game) => {
			const url = game?.thumbnails[0]?.imageUrl

			if (url) {
				req<HTMLImageElement>(item, ".btr-game-thumb").src = url
			}
		})

		const game = details.get(universeId)

		if (game) {
			void fillItem(item, userId, universeId, game)
		}

		content.append(item)
		items.push(item)
	}

	content.style.minHeight = ""
	setTimeout(() => keepSpace(HELD_AS, content.offsetHeight), SETTLED_AFTER)

	ctx.on(document.body, "click", (ev) => {
		const play = clicked(ev, ".btr-game-playbutton")

		if (play) {
			injectScript.call("profilePlayGame", Number(play["placeid"]))
			ev.preventDefault()
		}
	})
}
