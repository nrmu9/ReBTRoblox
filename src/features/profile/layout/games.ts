import { heldSpace, keepSpace } from "@/dom/holdSpace"
import { api, orNull } from "@/api"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { delay, formatNumber, formatUrlName } from "@/util"
import { componentOf, profileSent, waitForComponent } from "@/features/profile/profileData"
import { field, isId, type WithId } from "@/api/check"
import type { GameDetails } from "@/api/endpoints/games"
import type { Layout } from "@/features/profile/layout/types"
import { createPager } from "@/ui/legacyPager"
import { loggedInUserPromise } from "@/runtime/user"
import { gameShots, games as gameCache, places, thumbnails } from "@/api/cache"
import { STATE_LAYER } from "@/ui/stateLayer"
import { on } from "@/dom/events"
import { req, find } from "@/dom/query"

const PAGE_SIZE = 5
const OPEN_SECONDS = 0.25

/** How long the page usually takes to send Experiences; after that, it's asked for. */
const LISTED_WAIT = 4000
// Their height with a game open, for the next profile's to be held.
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

const gameItem = () =>
	html` <div class="btr-game">
		<div class="btr-game-button clip group/interactable">
			<div class="${STATE_LAYER}"></div>
			<span class="btr-game-title shimmer">&nbsp;</span>
		</div>
		<div class="btr-game-content" style="max-height:0">
			<a class="btr-game-thumb-container" href="#">
				<img class="btr-game-thumb" />
				<img class="btr-game-icon" />
			</a>
			<div class="btr-game-desc">
				<span class="btr-game-desc-content"></span>
			</div>
			<div class="btr-game-info">
				<div class="btr-game-playbutton-container">
					<span class="spinner spinner-default"></span>
				</div>
				<div class="btr-game-stats">
					<ul class="hlist">
						<li class="list-item">
							<div class="text-label slide-item-stat-title">Playing</div>
							<div class="text-lead slide-item-members-count">&nbsp;</div>
						</li>
						<li class="list-item">
							<div class="text-label slide-item-stat-title">Visits</div>
							<div class="text-lead text-overflow slide-item-visits">&nbsp;</div>
						</li>
					</ul>
				</div>
			</div>
		</div>
	</div>`

const ownerMenu = (universeId: number) => html`
	<div class="btr-game-dropdown">
		<a
			class="rbx-menu-item btn-generic-more-sm"
			data-toggle="popover"
			data-container="body"
			data-bind="btr-placedrop-${universeId}"
			data-original-title=""
			title=""
			><span class="icon-more"></span
		></a>
		<div data-toggle="btr-placedrop-${universeId}" style="display:none">
			<ul class="dropdown-menu" role="menu"></ul>
		</div>
	</div>
`

const ownerMenuItems = (universeId: number, placeId: number) => {
	const dashboard = `https://create.roblox.com/dashboard/creations/experiences/${universeId}`

	return [
		html`<li>
			<a class="btr-btn-edit-place" data-gameid=${universeId} data-placeid=${placeId}
				><div>Edit</div></a
			>
		</li>`,
		html`<li>
			<a href="${dashboard}/overview"><div>View Analytics</div></a>
		</li>`,
		html`<li>
			<a href="https://advertise.roblox.com/"><div>Promote this Experience</div></a>
		</li>`,
		html`<li>
			<a href="${dashboard}/places/${placeId}/configure"><div>Configure this Place</div></a>
		</li>`,
		html`<li>
			<a href="${dashboard}/configure"><div>Configure this Experience</div></a>
		</li>`,
		html`<li>
			<a href="${dashboard}/localization"><div>Configure Localization</div></a>
		</li>`,
		html`<li>
			<a class="btr-btn-toggle-profile" data-placeid="${placeId}"><div>Remove from Profile</div></a>
		</li>`,
	]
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

const addShowMore = (desc: HTMLElement) => {
	if (desc.scrollHeight <= desc.offsetHeight) {
		return
	}

	const descToggle = html`<span class="btr-toggle-description">Show More</span>`
	desc.after(descToggle)

	on(descToggle, "click", () => {
		const parent = desc.parentElement
		if (!parent) {
			return
		}

		const expanded = !parent.classList.contains("expanded")
		parent.classList.toggle("expanded", expanded)

		descToggle.textContent = expanded ? "Show Less" : "Show More"
	})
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
			req(item, ".dropdown-menu").append(...ownerMenuItems(universeId, placeId))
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

	if (!placeDetails || placeDetails.isPlayable) {
		req(item, ".btr-game-playbutton-container").replaceChildren(
			html`<div class="btr-game-playbutton btn-primary-lg" data-placeid=${placeId}>Play</div>`,
		)
	} else {
		req(item, ".btr-game-playbutton-container").replaceChildren(html`
			<div
				title="${PROHIBITED_REASONS[placeDetails.reasonProhibited] || placeDetails.reasonProhibited}"
				class="btr-place-prohibited btn-common-play-game-unplayable-lg btn-primary-lg"
				disabled
			>
				<span class="icon-status-unavailable-secondary"></span>
				<span class="btn-text">Unavailable</span>
			</div>
		`)
	}
}

/** Dataset numbers of the closest match to a click, as the buttons are drawn again per page. */
const clicked = (ev: Event, selector: string) =>
	(ev.target as Element | null)?.closest?.<HTMLElement>(selector)?.dataset ?? null

/** Their experiences: the ones added to the profile and every public one, five to a page. */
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

	// Experiences has the games added to the profile; Roblox doesn't always send it.
	const listed = await Promise.race([
		waitForComponent(profileId, "Experiences"),
		delay(LISTED_WAIT).then(() =>
			componentOf(profileSent(profileId), "Experiences")
				? profileSent(profileId)
				: orNull(api.profiles.components({ userId, components: ["Experiences"] })),
		),
	])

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
				? html`<div class="section-content-off btr-section-content-off">
						Couldn't load their experiences
					</div>`
				: html`<div class="section-content-off btr-section-content-off">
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

	const pager = createPager(false, true)

	content.after(pager)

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

	pager.onsetpage = loadPage

	pager.setMaxPage(Math.floor((experiences.length - 1) / PAGE_SIZE) + 1)

	for (const { universeId } of experiences) {
		const index = items.length
		const item = gameItem()

		item.style.display = index < PAGE_SIZE ? "" : "none"

		on(req(item, ".btr-game-button"), "click", () => select(item))
		if (index === 0) {
			select(item, true)
		}

		void loggedInUserPromise.then((loggedInUser) => {
			if (userId !== loggedInUser) {
				return
			}

			item.prepend(ownerMenu(universeId))
			injectScript.call("setupGamePopovers", `[data-bind='btr-placedrop-${universeId}']`)
		})

		find(content, ">.spinner")?.remove()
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
		const edit = clicked(ev, ".btr-btn-edit-place")
		const remove = clicked(ev, ".btr-btn-toggle-profile")

		if (play) {
			injectScript.call("profilePlayGame", Number(play["placeid"]))
		} else if (edit) {
			injectScript.call("profileEditPlace", Number(edit["gameid"]), Number(edit["placeid"]))
		} else if (remove) {
			void orNull(
				api.inventory.removeFromCollection({ itemType: "asset", id: Number(remove["placeid"]) }),
			)
		} else {
			return
		}

		ev.preventDefault()
	})
}
