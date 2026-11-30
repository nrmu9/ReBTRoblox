import { api, orNull } from "@/api"
import { games as gameCache, thumbnails } from "@/api/cache"
import { html } from "@/dom/html"
import { shortCount, votePercent } from "@/features/home/continueOrder"
import type { HiddenGame } from "@/features/hiddenGames/lists"
import { BATCH, inBatches } from "@/api/helpers"
import { createPager } from "@/ui/legacyPager"
import { findAll, req } from "@/dom/query"

const ICON_SIZE = "150x150" as const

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

/** Roblox answers some hidden games with a blank entry, so those keep their list's name. */
const loadDetails = async (games: HiddenGame[]) => {
	const missing = games.filter((game) => !details.has(game.universeId))

	if (!missing.length) {
		return
	}

	const ids = missing.map((game) => game.universeId)

	const [infos, votes, icons] = await Promise.all([
		gameCache.getMany(ids),
		inBatches(ids, BATCH.games, (batch) => orNull(api.games.votes({ universeIds: batch }))),
		thumbnails.getMany("GameIcon", ids, ICON_SIZE, { format: "Webp", placeholders: true }),
	])

	for (const game of missing) {
		const info = infos.get(game.universeId)
		const vote = votes.find((entry) => entry.id === game.universeId)
		const icon = icons.get(game.universeId)

		details.set(game.universeId, {
			universeId: game.universeId,
			rootPlaceId: info?.rootPlaceId || game.rootPlaceId,
			name: info?.name || game.name,
			playing: isCount(info?.playing) ? info.playing : 0,
			upVotes: isCount(vote?.upVotes) ? vote.upVotes : 0,
			downVotes: isCount(vote?.downVotes) ? vote.downVotes : 0,
			icon: icon?.startsWith("https://") ? icon : null,
		})
	}
}

const gameUrl = (game: CardDetails) => `https://www.roblox.com/games/${game.rootPlaceId}`

/** Roblox's Angular cards have a space between their labels, its React ones none. */
type LabelGap = "space" | "none"

const stats = (game: CardDetails, gap: LabelGap) => {
	const info = html`<div class="game-card-info">
		<span class="info-label icon-votes-gray"></span>
		<span class="info-label vote-percentage-label">${votePercent(game.upVotes, game.downVotes)}</span>
		<span class="info-label icon-playing-counts-gray"></span>
		<span class="info-label playing-counts-label" title="${game.playing}"
			>${shortCount(game.playing)}</span
		>
	</div>`

	if (gap === "space") {
		for (const label of findAll(info, ".info-label").slice(1)) {
			label.before(" ")
		}
	}

	return info
}

const withIcon = (card: HTMLElement, game: CardDetails) => {
	if (game.icon) {
		req<HTMLImageElement>(card, "img").src = game.icon
	}

	return card
}

// Roblox's own tags, so whatever it styles by tag applies here too.
const groupCard = (game: CardDetails) => {
	const card = html`<li class="list-item">
		<group-games-item class="game-card game-tile">
			<div class="game-card-container">
				<a class="game-card-link" href="${gameUrl(game)}">
					<thumbnail-2d class="game-card-thumb-container">
						<span class="thumbnail-2d-container">
							<img alt="" title="" />
						</span>
					</thumbnail-2d>
					<div class="game-card-name game-name-title" title="${game.name}">${game.name}</div>
				</a>
			</div>
		</group-games-item>
	</li>`

	req(card, "a").append(stats(game, "space"))
	return withIcon(card, game)
}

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

	req(card, ".game-card-container").append(stats(game, "space"))
	return withIcon(card, game)
}

/** Every layout pages the same way, with the pager under the cards; shows the first page. */
const pageThrough = (
	games: HiddenGame[],
	list: HTMLElement,
	pageSize: number,
	makeCard: (game: CardDetails) => HTMLElement,
) => {
	let shown = 0

	const show = async (page: number) => {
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

	const pager = createPager(false, true)

	pager.onsetpage = (page) => {
		pager.setPage(page)
		void show(page)
	}

	list.after(pager)
	pager.setMaxPage(Math.ceil(games.length / pageSize))
	pager.onsetpage(1)
}

/** Whole rows of the four that fit on a community page and the six on Roblox's profile. */
const PAGE_SIZE = 12

export const groupSection = (games: HiddenGame[]): HTMLElement => {
	const section = html`<div class="section btr-hidden-games">
		<div class="container-header">
			<h2>Hidden Experiences</h2>
		</div>
		<div class="group-games group-section-content-transparent">
			<ul class="hlist game-cards"></ul>
		</div>
	</div>`

	pageThrough(games, req(section, "ul.game-cards"), PAGE_SIZE, groupCard)
	return section
}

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

	req(card, "a").append(stats(game, "none"))
	return withIcon(card, game)
}

export const nativeProfileSection = (games: HiddenGame[]): HTMLElement => {
	const section = html`<div class="btr-native-hidden-games">
		<div class="btr-native-hidden-games-header flex items-center">
			<h2 class="content-emphasis text-heading-small padding-none inline-block">Hidden Experiences</h2>
		</div>
		<div class="btr-native-hidden-games-list"></div>
	</div>`

	pageThrough(games, req(section, ".btr-native-hidden-games-list"), PAGE_SIZE, nativeProfileCard)
	return section
}

/** The same page size as Favorites next to it. */
const PROFILE_PAGE_SIZE = 6

export const profileSection = (games: HiddenGame[]): HTMLElement => {
	const section = html`<div class="btr-profile-hidden-games">
		<div class="container-header">
			<h2>Hidden Experiences</h2>
		</div>
		<div>
			<ul class="hlist game-cards"></ul>
		</div>
	</div>`

	pageThrough(games, req(section, "ul"), PROFILE_PAGE_SIZE, profileCard)
	return section
}
