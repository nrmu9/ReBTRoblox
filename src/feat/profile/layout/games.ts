import { api, orNull } from "@/api"
import { html } from "@/core/html"
import { injectScript } from "@/core/messaging"
import { delay, formatNumber, formatUrlName } from "@/core/util"
import { profileSent, waitForComponent } from "@/feat/profile/profileData"
import type { Layout } from "@/feat/profile/layout/types"
import { createPager } from "@/ui/legacyPager"
import { loggedInUserPromise } from "@/core/user"
import { RobloxApi } from "@/rbx/RobloxApi"
import { STATE_LAYER } from "@/ui/stateLayer"

const PAGE_SIZE = 5
const OPEN_SECONDS = 0.25

/** How long the page usually takes to send Experiences; after that, it's asked for. */
const LISTED_WAIT = 4000

const PROHIBITED_REASONS: Record<string, string> = {
	UniverseDoesNotHaveARootPlace: "This game has no root place",
	UniverseRootPlaceIsNotActive: "This game is not active",
	InsufficientPermissionFriendsOnly: "This game is friends only",
	InsufficientPermissionGroupOnly: "Group members only",
	UnderReview: "This game is under moderation review",
	PlaceHasNoPublishedVersion: "This place has no published version",
	ContextualPlayabilityUnrated: "This experience is not accessible because it is unrated",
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

const transition = (item: any, open: boolean, instant = false) => {
	const content = item.$req(".btr-game-content")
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

	descToggle.$on("click", () => {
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
const fillItem = async (item: HTMLElement, userId: number, universeId: number, gameDetails: any) => {
	const placeId = gameDetails.rootPlaceId

	item.$req<HTMLAnchorElement>(".btr-game-thumb-container").href =
		`https://www.roblox.com/games/${placeId}/${formatUrlName(gameDetails.name)}`
	item.$req(".btr-game-title").textContent = gameDetails.name
	item.$req(".btr-game-title").classList.remove("shimmer")

	void loggedInUserPromise.then((loggedInUser) => {
		if (userId === loggedInUser) {
			item.$req(".dropdown-menu").append(...ownerMenuItems(universeId, placeId))
		}
	})

	item.$req(".slide-item-members-count").textContent = formatNumber(gameDetails.playing)
	item.$req(".slide-item-visits").textContent = formatNumber(gameDetails.visits)

	RobloxApi.thumbnails.getPlaceIcons.batch(placeId, "150x150").then((json: any) => {
		const url = json?.data?.find((x: any) => x.targetId === placeId)?.imageUrl

		if (url) {
			item.$req<HTMLImageElement>(".btr-game-icon").src = url
		}
	})

	const _placeDetails = await RobloxApi.games.getPlaceDetails.batch(placeId)
	// Signed out, this answers with an error instead of a list.
	const placeDetails = Array.isArray(_placeDetails)
		? _placeDetails.find((x: any) => x.placeId === placeId)
		: null

	const desc = item.$req(".btr-game-desc-content")
	desc.textContent = placeDetails?.description || gameDetails.description || "This game has no description"

	// By selector, as chrome cannot hand an element to the page.
	desc.dataset.btrLinkify = String(placeId)
	injectScript.call("linkify", `[data-btr-linkify="${placeId}"]`)

	addShowMore(desc)

	if (placeDetails?.isPlayable ?? true) {
		item.$req(".btr-game-playbutton-container").replaceChildren(
			html`<div class="btr-game-playbutton btn-primary-lg" data-placeid=${placeId}>Play</div>`,
		)
	} else {
		item.$req(".btr-game-playbutton-container").replaceChildren(html`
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
	games: Promise<any>,
): Promise<void> => {
	// Experiences has the games added to the profile; Roblox doesn't always send it.
	const listed: any = await Promise.race([
		waitForComponent(profileId, "Experiences"),
		delay(LISTED_WAIT).then(() =>
			profileSent(profileId)?.components?.Experiences
				? profileSent(profileId)
				: RobloxApi.userProfiles.getComponents(userId, ["Experiences"]).catch(() => null),
		),
	])

	const publicGames = (await games.catch(() => null))?.data ?? []

	const listedExperiences: { universeId: number }[] = [
		...new Set<number>([
			...(listed?.components?.Experiences?.experiences ?? []).map(
				(experience: any) => experience.universeId,
			),
			...publicGames.map((game: any) => game.id),
		]),
	].map((universeId) => ({ universeId }))

	const content = root.$req(".btr-profile-games > .btr-games-content")

	// Asked for first, as Roblox can leave any of them out of its answer.
	const details = new Map<number, any>()

	await Promise.all(
		listedExperiences.map(({ universeId }) =>
			RobloxApi.games.getGameDetails
				.batch(universeId)
				.then((json: any) => {
					const game = json?.data?.find((x: any) => x.id === universeId)

					if (game) {
						details.set(universeId, game)
					}
				})
				.catch(() => {}),
		),
	)

	const experiences = listedExperiences.filter(({ universeId }) => details.has(universeId))

	if (!experiences.length) {
		content.replaceChildren(
			listedExperiences.length
				? html`<div class="section-content-off btr-section-content-off">
						Could not load their experiences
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
		const prev = content.$find(".selected")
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

		select(items[(page - 1) * PAGE_SIZE], true)
	}

	pager.onsetpage = loadPage

	pager.setMaxPage(Math.floor((experiences.length - 1) / PAGE_SIZE) + 1)

	for (const { universeId } of experiences) {
		const index = items.length
		const item = gameItem()

		item.style.display = index < PAGE_SIZE ? "" : "none"

		item.$req(".btr-game-button").$on("click", () => select(item))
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

		content.$find(">.spinner")?.remove()
		item.classList.add("visible")

		RobloxApi.thumbnails.getGameThumbnails.batch(universeId, "768x432").then((json: any) => {
			const url = json?.data?.find((x: any) => x.universeId === universeId)?.thumbnails?.[0]?.imageUrl

			if (url) {
				item.$req<HTMLImageElement>(".btr-game-thumb").src = url
			}
		})

		void fillItem(item, userId, universeId, details.get(universeId))

		content.append(item)
		items.push(item)
	}

	ctx.on(document.body, "click", (ev) => {
		const play = clicked(ev, ".btr-game-playbutton")
		const edit = clicked(ev, ".btr-btn-edit-place")
		const remove = clicked(ev, ".btr-btn-toggle-profile")

		if (play) {
			injectScript.call("profilePlayGame", +play.placeid!)
		} else if (edit) {
			injectScript.call("profileEditPlace", +edit.gameid!, +edit.placeid!)
		} else if (remove) {
			void orNull(api.inventory.removeFromCollection({ itemType: "asset", id: +remove.placeid! }))
		} else {
			return
		}

		ev.preventDefault()
	})
}
