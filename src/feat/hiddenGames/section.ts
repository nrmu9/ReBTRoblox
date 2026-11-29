import { html } from "@/core/html"
import { getJson } from "@/core/util"
import { shortCount, votePercent } from "@/feat/home/continueOrder"
import { createPager } from "@/pages/common"
import type { HiddenGame } from "@/feat/hiddenGames/lists"
import { BATCH, inBatches } from "@/rbx/requests"

// The Hidden Experiences section: game cards for the hidden games, a page at
// a time, under a heading and pager like the ones of the section next to it.
// Each page's names, votes, players and icons are asked for as it is shown.

const ICON_SIZE = "150x150"

interface CardDetails {
	universeId: number
	rootPlaceId: number
	name: string
	playing: number
	upVotes: number
	downVotes: number
	icon: string | null
}

const details = new Map<number, CardDetails>()

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

/**
 * Names, votes, players and icons of the games not yet known: three requests
 * a batch. Roblox answers about some hidden games with a blank entry, so
 * those keep the name and place their list gave.
 */
const loadDetails = async (games: HiddenGame[]) => {
	const missing = games.filter((game) => !details.has(game.universeId))

	if (!missing.length) {
		return
	}

	const list = (url: (batch: number[]) => string, size: number) =>
		inBatches(
			missing.map((game) => game.universeId),
			size,
			async (batch) => (await getJson<{ data?: any[] }>(url(batch)))?.data,
		)

	const [infos, votes, icons] = await Promise.all([
		list((batch) => `https://games.roblox.com/v1/games?universeIds=${batch.join(",")}`, BATCH.games),
		list(
			(batch) => `https://games.roblox.com/v1/games/votes?universeIds=${batch.join(",")}`,
			BATCH.games,
		),
		list(
			(batch) =>
				`https://thumbnails.roblox.com/v1/games/icons?universeIds=${batch.join(",")}&size=${ICON_SIZE}&format=Webp&isCircular=false`,
			BATCH.thumbnails,
		),
	])

	for (const game of missing) {
		const info = infos.find((entry) => entry?.id === game.universeId)
		const vote = votes.find((entry) => entry?.id === game.universeId)
		const icon = icons.find((entry) => entry?.targetId === game.universeId)?.imageUrl

		details.set(game.universeId, {
			universeId: game.universeId,
			rootPlaceId:
				Number.isSafeInteger(info?.rootPlaceId) && info.rootPlaceId > 0
					? info.rootPlaceId
					: game.rootPlaceId,
			name: typeof info?.name === "string" && info.name ? info.name : game.name,
			playing: isCount(info?.playing) ? info.playing : 0,
			upVotes: isCount(vote?.upVotes) ? vote.upVotes : 0,
			downVotes: isCount(vote?.downVotes) ? vote.downVotes : 0,
			icon: typeof icon === "string" && icon.startsWith("https://") ? icon : null,
		})
	}
}

const gameUrl = (game: CardDetails) => `https://www.roblox.com/games/${game.rootPlaceId}`

/** The votes and players line Roblox's game cards end with. */
const stats = (game: CardDetails) =>
	html`<div class="game-card-info">
		<span class="info-label icon-votes-gray"></span>
		<span class="info-label vote-percentage-label">${votePercent(game.upVotes, game.downVotes)}</span>
		<span class="info-label icon-playing-counts-gray"></span>
		<span class="info-label playing-counts-label" title="${game.playing}"
			>${shortCount(game.playing)}</span
		>
	</div>`

const withIcon = (card: HTMLElement, game: CardDetails) => {
	if (game.icon) {
		card.$req<HTMLImageElement>("img").src = game.icon
	}

	return card
}

/** A card like those of a community's Experiences. */
const groupCard = (game: CardDetails) => {
	const card = html`<li class="list-item">
		<div class="game-card game-tile">
			<div class="game-card-container">
				<a class="game-card-link" href="${gameUrl(game)}">
					<div class="game-card-thumb-container">
						<span class="thumbnail-2d-container">
							<img alt="" title="" />
						</span>
					</div>
					<div class="game-card-name game-name-title" title="${game.name}">${game.name}</div>
				</a>
			</div>
		</div>
	</li>`

	card.$req("a").append(stats(game))
	return withIcon(card, game)
}

/** A card like those of Favorites in ReBTRoblox's profile. */
const profileCard = (game: CardDetails) => {
	const card = html`<li class="list-item game-card">
		<div class="card-item game-card-container">
			<a href="${gameUrl(game)}" title="${game.name}">
				<div class="game-card-thumb-container">
					<img class="game-card-thumb card-thumb" alt="" />
				</div>
				<div class="text-overflow game-card-name" title="${game.name}">${game.name}</div>
			</a>
		</div>
	</li>`

	card.$req(".game-card-container").append(stats(game))
	return withIcon(card, game)
}

/**
 * Shows the games a page at a time in `list`, with cards from `makeCard`.
 * Answers the function that shows a page.
 */
const pageThrough = (
	games: HiddenGame[],
	list: HTMLElement,
	pageSize: number,
	makeCard: (game: CardDetails) => HTMLElement,
) => {
	let shown = 0

	return async (page: number) => {
		const onPage = games.slice((page - 1) * pageSize, page * pageSize)
		const request = ++shown

		list.replaceChildren(html`<span class="spinner spinner-default"></span>`)
		await loadDetails(onPage)

		// Another page was picked while this one loaded.
		if (request !== shown) {
			return
		}

		list.replaceChildren(
			...onPage.flatMap((game) => {
				const card = details.get(game.universeId)
				return card ? [makeCard(card)] : []
			}),
		)
	}
}

/**
 * Roblox's pager from over a community's Experiences, which pages through
 * the games with `show`. Shows the first page.
 */
const robloxPager = (pages: number, show: (page: number) => void) => {
	const pager = html`<div class="pager-holder">
		<ul class="pager">
			<li class="pager-prev">
				<button type="button" class="btn-generic-left-sm" aria-label="Previous page">
					<span class="icon-left"></span>
				</button>
			</li>
			<li><span class="btr-hidden-games-page"></span></li>
			<li class="pager-next">
				<button type="button" class="btn-generic-right-sm" aria-label="Next page">
					<span class="icon-right"></span>
				</button>
			</li>
		</ul>
	</div>`

	const prev = pager.$req<HTMLButtonElement>(".pager-prev button")
	const next = pager.$req<HTMLButtonElement>(".pager-next button")
	let current = 1

	const go = (page: number) => {
		current = Math.min(Math.max(page, 1), pages)
		pager.$req(".btr-hidden-games-page").textContent = `Page ${current}`
		prev.disabled = current <= 1
		next.disabled = current >= pages
		show(current)
	}

	prev.$on("click", () => go(current - 1))
	next.$on("click", () => go(current + 1))
	go(1)

	return pager
}

/** Twelve, which fills whole rows at the widths a community page and a profile have. */
const PAGE_SIZE = 12

/** The section for a community's About tab, built like its Experiences, pager included. */
export const groupSection = (games: HiddenGame[]): HTMLElement => {
	const section = html`<div class="section btr-hidden-games">
		<div class="container-header">
			<h2>Hidden Experiences</h2>
		</div>
		<div class="group-games group-section-content-transparent">
			<ul class="hlist game-cards"></ul>
		</div>
	</div>`

	const show = pageThrough(games, section.$req("ul.game-cards"), PAGE_SIZE, groupCard)
	section.$req(".container-header").append(robloxPager(Math.ceil(games.length / PAGE_SIZE), show))

	return section
}

/** A card like those of Games on Roblox's own profile. */
const nativeProfileCard = (game: CardDetails) => {
	const card = html`<div class="grid-item-container game-card-container" data-testid="game-tile">
		<a class="game-card-link" href="${gameUrl(game)}">
			<div class="game-card-thumb-container">
				<span class="thumbnail-2d-container game-tile-thumb">
					<img alt="${game.name}" />
				</span>
			</div>
			<div class="game-card-name game-name-title" title="${game.name}">${game.name}</div>
		</a>
	</div>`

	card.$req("a").append(stats(game))
	return withIcon(card, game)
}

/** The section for Roblox's own profile, built like its Games. */
export const nativeProfileSection = (games: HiddenGame[]): HTMLElement => {
	const section = html`<div class="btr-native-hidden-games">
		<div class="btr-native-hidden-games-header flex items-center">
			<h2 class="content-emphasis text-heading-small padding-none inline-block">Hidden Experiences</h2>
		</div>
		<div class="btr-native-hidden-games-list"></div>
	</div>`

	const show = pageThrough(
		games,
		section.$req(".btr-native-hidden-games-list"),
		PAGE_SIZE,
		nativeProfileCard,
	)
	section
		.$req(".btr-native-hidden-games-header")
		.append(robloxPager(Math.ceil(games.length / PAGE_SIZE), show))

	return section
}

/** The same page size as Favorites next to it. */
const PROFILE_PAGE_SIZE = 6

/** The section for a profile in ReBTRoblox's layout, built like its Favorites. */
export const profileSection = (games: HiddenGame[]): HTMLElement => {
	const section = html`<div class="btr-profile-hidden-games">
		<div class="container-header">
			<h2>Hidden Experiences</h2>
		</div>
		<div>
			<ul class="hlist game-cards"></ul>
		</div>
	</div>`

	const list = section.$req("ul")
	const show = pageThrough(games, list, PROFILE_PAGE_SIZE, profileCard)
	const pager = createPager(false, true)

	pager.onsetpage = (page) => {
		pager.setPage(page)
		void show(page)
	}

	list.after(pager)
	pager.setMaxPage(Math.ceil(games.length / PROFILE_PAGE_SIZE))
	pager.onsetpage(1)

	return section
}
