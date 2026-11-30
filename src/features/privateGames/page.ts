import { defineFeature } from "@/runtime/define"
import { waitFor, watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { find, req, findAll } from "@/dom/query"
import { formatNumber, formatUrlName } from "@/util"
import { SETTINGS } from "@/platform/settings"
import { thumbnails } from "@/api/cache"
import {
	type Badge,
	type Creator,
	type GameInfo,
	type Maturity,
	type PlaceInfo,
	type Playability,
	creatorFromPlace,
	getBadges,
	getGameInfo,
	getMaturity,
	getPlaceInfo,
	getPlayability,
	getThumbnails,
	getVotes,
} from "@/features/privateGames/data"
import { badgeRarity, playabilityText, statusIcon } from "@/features/privateGames/status"
import { applyPageStyles } from "@/features/privateGames/styles"
import { loadStore } from "@/features/privateGames/store"
import { on } from "@/dom/events"
import { setStatDate, type StatDate } from "@/features/game/statDates"

// Roblox answers /private-games/<placeId> with its error page, which this page replaces.
const ERROR_CONTENT = "#content > .request-error-page-content"

/** As many as Roblox's game page shows. */
const THUMBNAIL_COUNT = 10

/** Badges shown at first and per See More, as Roblox's page does. */
const BADGES_SHOWN = 3
const BADGES_MORE = 10

const showErrorPage = () => {
	// The page code runs before there is a body, when the setting is off.
	watch("body", (body) => body.classList.add("btr-private-game-none"), { once: true })
	find(document, ".btr-private-game-loading")?.remove()
}

const formatDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : null)

const creatorUrl = (creator: Creator) =>
	creator.type === "Group"
		? `https://www.roblox.com/communities/${creator.id}/${formatUrlName(creator.name)}`
		: `https://www.roblox.com/users/${creator.id}/profile`

const verifiedBadge = () =>
	html`<svg class="btr-private-verified" viewBox="0 0 28 28" aria-label="Verified Badge Icon" role="img">
		<rect
			x="5.89"
			y="0"
			width="22.4"
			height="22.4"
			rx="3"
			transform="rotate(15 5.89 0)"
			fill="#3385FF"
		></rect>
		<path
			d="M10 14.5l3 3 6.5-7"
			stroke="#fff"
			stroke-width="2.4"
			fill="none"
			stroke-linecap="round"
			stroke-linejoin="round"
		></path>
	</svg>`

// A game Roblox calls playable can still be one it won't show you, such as one for some ages.
const statusBox = (place: PlaceInfo, playability: Playability | null) => {
	const status = playability?.status ?? place.reasonProhibited
	const playable = playability?.isPlayable ?? place.isPlayable
	const text = playable
		? "Roblox doesn't show this experience's page"
		: playabilityText(status, playability?.displayText)

	return html`<div class="game-details-play-button-container btr-private-game-status radius-medium">
		<span class="icon ${statusIcon(status)}"></span>
		<span class="text-label-medium">${text}</span>
	</div>`
}

// Favoriting a game you can't play isn't offered.
const favoritesCount = (count: number) =>
	html`<li class="game-favorite-button-container btr-private-favorites">
		<div class="favorite-button" title="Favorites">
			<div class="icon-favorite"></div>
			<div class="icon-label">${formatNumber(count)}</div>
		</div>
	</li>`

const votesPanel = (votes: { up: number; down: number }) => {
	const total = votes.up + votes.down
	const percent = total ? Math.round((votes.up / total) * 100) : 0

	return html`<li class="voting-panel body btr-private-votes">
		<div class="vote-summary">
			<div class="voting-details">
				<div class="users-vote">
					<div class="upvote"><span class="icon-like"></span></div>
					<div class="vote-details">
						<div class="vote-container">
							<div class="vote-background ${total ? "has-votes" : ""}"></div>
							<div class="vote-percentage" style="width: ${percent}%"></div>
							<div class="vote-mask">
								<div class="segment seg-1"></div>
								<div class="segment seg-2"></div>
								<div class="segment seg-3"></div>
								<div class="segment seg-4"></div>
							</div>
						</div>
						<div class="vote-numbers">
							<div class="count-left">
								<span class="vote-text" title="${votes.up}">${formatNumber(votes.up)}</span>
							</div>
							<div class="count-right">
								<span class="vote-text" title="${votes.down}"
									>${formatNumber(votes.down)}</span
								>
							</div>
						</div>
					</div>
					<div class="downvote"><span class="icon-dislike"></span></div>
				</div>
			</div>
		</div>
	</li>`
}

const carousel = (container: HTMLElement, images: string[], name: string) => {
	if (!images.length) {
		return
	}

	const slides = images.map(
		(src, index) =>
			html`<span
				class="thumbnail-2d-container carousel-item ${index === 0 ? "carousel-item-active" : ""}"
				><img src="${src}" alt="${name}"
			/></span>`,
	)

	const holder = html`<div data-testid="carousel"></div>`
	holder.append(...slides)
	container.replaceChildren(holder)

	if (slides.length < 2) {
		return
	}

	let current = 0
	const show = (step: number) => {
		slides[current]?.classList.remove("carousel-item-active")
		current = (current + step + slides.length) % slides.length
		slides[current]?.classList.add("carousel-item-active")
	}

	const controls = html`<div class="carousel-controls-container">
		<button
			type="button"
			class="carousel-controls carousel-controls-left btn-primary-md btn-min-width"
			aria-label="Back"
		>
			<span class="icon-chevron-heavy-left"></span>
		</button>
		<button
			type="button"
			class="carousel-controls carousel-controls-right btn-primary-md btn-min-width"
			aria-label="Next"
		>
			<span class="icon-chevron-heavy-right"></span>
		</button>
	</div>`

	on(controls, "click", ".carousel-controls-left", () => show(-1))
	on(controls, "click", ".carousel-controls-right", () => show(1))
	holder.append(controls)
}

type Stat = [label: string, value: string | null, date?: StatDate]

const statsList = (game: GameInfo | null) => {
	const dates: Record<StatDate, string | null> = {
		Created: game?.created ?? null,
		Updated: game?.updated ?? null,
	}

	const stats: Stat[] = [
		["Active", game?.playing != null ? formatNumber(game.playing) : null],
		["Favorites", game?.favorites != null ? formatNumber(game.favorites) : null],
		["Visits", game?.visits != null ? formatNumber(game.visits) : null],
		["Created", formatDate(dates.Created), "Created"],
		["Updated", formatDate(dates.Updated), "Updated"],
		["Server Size", game?.maxPlayers != null ? formatNumber(game.maxPlayers) : null],
		["Genre", game?.genre ?? null],
		["Subgenre", game?.subgenre ?? null],
	]

	const list = html`<ul class="border-top border-bottom game-stat-container"></ul>`
	const exact = SETTINGS.get("gamedetails.exactDates")

	for (const [label, value, date] of stats) {
		if (!value) {
			continue
		}

		const stat = html`<li class="game-stat">
			<p class="text-label text-overflow font-caption-header">${label}</p>
			<p class="text-lead font-caption-body">${value}</p>
		</li>`
		const iso = date ? dates[date] : null

		if (date && iso) {
			setStatDate(req(stat, ".text-lead"), date, iso, exact)
		}

		list.append(stat)
	}

	return list
}

const maturityDetails = (maturity: Maturity) =>
	html`<div
		id="game-age-recommendation-details-container"
		class="game-age-recommendation-details-container"
	>
		<div class="age-rating-details col-xs-12 section-content">
			<a
				class="age-rating-age-bracket text-lead text-link"
				href="https://www.roblox.com/info/age-recommendations-policy"
				target="_blank"
				rel="noopener noreferrer"
				>${maturity.label}</a
			><span class="age-rating-display-name text">${maturity.descriptors.join(", ")}</span>
		</div>
	</div>`

const badgeRow = (badge: Badge, icon: string | undefined) => {
	const row = html`<li class="stack-row badge-row">
		<div class="badge-image">
			<a href="https://www.roblox.com/badges/${badge.id}/${formatUrlName(badge.name)}"
				><span class="thumbnail-2d-container badge-image-container"></span
			></a>
		</div>
		<div class="badge-content">
			<div class="badge-data-container">
				<div class="font-header-2 badge-name">${badge.name}</div>
				<p class="para-overflow">${badge.description}</p>
			</div>
			<ul class="badge-stats-container">
				<li>
					<div class="text-label">Rarity</div>
					<div class="font-header-2 badge-stats-info">${badgeRarity(badge.winRate * 100)}</div>
				</li>
				<li>
					<div class="text-label">Won Yesterday</div>
					<div class="font-header-2 badge-stats-info">${formatNumber(badge.wonYesterday)}</div>
				</li>
				<li>
					<div class="text-label">Won Ever</div>
					<div class="font-header-2 badge-stats-info">${formatNumber(badge.wonEver)}</div>
				</li>
			</ul>
		</div>
	</li>`

	if (icon) {
		req(row, ".badge-image-container").append(html`<img src="${icon}" alt="" />`)
	}

	return row
}

const loadBadges = async (section: HTMLElement, universeId: number) => {
	const badges = await getBadges(universeId)

	if (!badges.length) {
		return
	}

	const icons = await thumbnails.getMany(
		"BadgeIcon",
		badges.map((badge) => badge.id),
		"150x150",
		{ placeholders: true },
	)

	const list = req(section, ".stack-list")
	const more = req(section, ".btr-private-badges-more")
	let shown = 0

	const showMore = (count: number) => {
		for (const badge of badges.slice(shown, shown + count)) {
			list.append(badgeRow(badge, icons.get(badge.id)))
		}

		shown = Math.min(badges.length, shown + count)
		more.hidden = shown >= badges.length
	}

	on(more, "click", "button", () => showMore(BADGES_MORE))
	showMore(BADGES_SHOWN)
	section.hidden = false
}

const tabs = (page: HTMLElement, universeId: number, place: PlaceInfo) => {
	let storeLoaded = false

	const select = (name: string) => {
		// forEach rather than for...of: Firefox can't iterate a DOM list from content code.
		findAll(page, ".rbx-tab").forEach((tab) => tab.classList.toggle("active", tab.id === `tab-${name}`))
		findAll(page, ".tab-pane").forEach((pane) => pane.classList.toggle("active", pane.id === name))

		if (name === "store" && !storeLoaded) {
			storeLoaded = true
			void loadStore(req(page, "#store"), universeId, place)
		}
	}

	on(page, "click", ".rbx-tab-heading", (event: Event) => {
		event.preventDefault()
		const name = (event.currentTarget as HTMLAnchorElement).getAttribute("href")?.slice(1)

		if (name) {
			select(name)
			history.replaceState(history.state, "", `#${name}`)
		}
	})

	if (location.hash === "#store") {
		select("store")
	}
}

interface PageData {
	place: PlaceInfo
	game: GameInfo | null
	creator: Creator | null
	playability: Playability | null
	votes: { up: number; down: number } | null
	maturity: Maturity | null
}

const buildPage = ({ place, game, creator, playability, votes, maturity }: PageData) => {
	const name = place.name || "Experience"

	const page = html`<div id="game-detail-page" class="row page-content inline-social btr-private-game">
		<div class="col-xs-12 section-content game-main-content remove-panel follow-button-enabled">
			<div class="game-details-carousel-container">
				<span class="thumbnail-2d-container carousel-item carousel-item-active"></span>
			</div>
			<div class="game-calls-to-action">
				<div class="game-title-container">
					<div class="game-title-row">
						<h1 class="game-name" title="${name}">${name}</h1>
					</div>
					<div class="game-creator with-verified-badge"></div>
					<div id="game-age-recommendation-container"></div>
				</div>
				<div class="game-buttons-container">
					<ul class="favorite-follow-vote-share"></ul>
				</div>
			</div>
		</div>
		<div class="col-xs-12 rbx-tabs-horizontal">
			<ul id="horizontal-tabs" class="nav nav-tabs" role="tablist">
				<li id="tab-about" class="rbx-tab tab-about active">
					<a class="rbx-tab-heading" href="#about"><span class="text-lead">About</span></a>
				</li>
				<li id="tab-store" class="rbx-tab tab-store">
					<a class="rbx-tab-heading" href="#store"><span class="text-lead">Store</span></a>
				</li>
			</ul>
			<div class="tab-content rbx-tab-content">
				<div class="tab-pane active" id="about">
					<div id="game-details-about-tab-container" class="game-details-about-tab-container">
						<div class="game-about-tab-container">
							<div class="game-description-container">
								<div class="container-header"><h2>Description</h2></div>
								<pre class="text game-description">${place.description}</pre>
								<div class="game-description-footer">
									<a
										class="text-report"
										href="/report-abuse/?targetId=${place.placeId}&abuseVector=place"
										>Report Abuse</a
									>
								</div>
							</div>
							<div class="stack badge-container game-badges-list" hidden>
								<div class="container-header"><h3>Badges</h3></div>
								<ul class="stack-list"></ul>
								<div class="btr-private-badges-more">
									<button type="button" class="btn-control-md btn-full-width">
										See More
									</button>
								</div>
							</div>
						</div>
					</div>
				</div>
				<div class="tab-pane store" id="store"></div>
			</div>
		</div>
	</div>`

	page.dataset["placeId"] = String(place.placeId)

	if (creator) {
		const byline = req(page, ".game-creator")
		byline.append(
			html`<span class="text-label">By</span>`,
			" ",
			html`<a class="text-name text-overflow" href="${creatorUrl(creator)}">${creator.name}</a>`,
		)

		if (creator.hasVerifiedBadge) {
			byline.append(verifiedBadge())
		}
	}

	req(page, ".game-buttons-container").prepend(statusBox(place, playability))

	const actions = req(page, ".favorite-follow-vote-share")

	if (game?.favorites != null) {
		actions.append(favoritesCount(game.favorites))
	}

	if (votes) {
		actions.append(votesPanel(votes))
	}

	const description = req(page, ".game-description-container")
	const footer = req(description, ".game-description-footer")

	if (!place.description.trim()) {
		req(description, ".container-header").remove()
		req(description, ".game-description").remove()
	}

	if (maturity) {
		req(page, "#game-age-recommendation-container").append(
			html`<div data-testid="content-maturity-label-container">
				<a class="age-recommendation-title text" href="#game-age-recommendation-details-container"
					>${maturity.label}</a
				>
			</div>`,
		)
		footer.before(maturityDetails(maturity))
	}

	footer.before(statsList(game))

	return page
}

let renderedPlace: number | null = null

const renderPrivateGame = async (placeId: number, signal: AbortSignal) => {
	if (renderedPlace === placeId) {
		return
	}
	renderedPlace = placeId

	if (!SETTINGS.get("gamedetails.privateGames")) {
		showErrorPage()
		return
	}

	void waitFor("#content", { signal }).then((content) => {
		if (content && !content.querySelector(".btr-private-game-loading")) {
			content.prepend(html`<div class="spinner spinner-default btr-private-game-loading"></div>`)
		}
	})

	const place = await getPlaceInfo(placeId)

	if (!place) {
		showErrorPage()
		return
	}

	const { universeId } = place

	const [game, playability, votes, maturity] = await Promise.all([
		getGameInfo(universeId),
		getPlayability(universeId),
		getVotes(universeId),
		getMaturity(universeId),
		// A private place's game address still gets a game page, with every game stylesheet.
		applyPageStyles("game", () => Promise.resolve(`/games/${placeId}`)),
	])

	const creator = game?.creator ?? (await creatorFromPlace(place))
	const page = buildPage({ place, game, creator, playability, votes, maturity })

	document.title = `${place.name || "Experience"} - Roblox`
	history.replaceState(
		history.state,
		"",
		`${location.pathname.replace(/(\/private-games\/\d+).*$/i, "$1")}/${formatUrlName(place.name)}${location.search}${location.hash}`,
	)

	const error = await waitFor(ERROR_CONTENT, { signal })

	if (!error) {
		return
	}

	find(document, ".btr-private-game-loading")?.remove()
	error.replaceWith(page)

	void getThumbnails(universeId, THUMBNAIL_COUNT).then((images) =>
		carousel(req(page, ".game-details-carousel-container"), images, place.name),
	)
	void loadBadges(req(page, ".game-badges-list"), universeId)
	tabs(page, universeId, place)
}

/** Roblox's error page for a game it won't show becomes the game's page. */
export const privateGameFeature = defineFeature({
	id: "privateGame",
	pages: "privategame",
	async run(ctx) {
		const placeId = Number.parseInt(ctx.params[0] ?? "", 10)

		if (Number.isSafeInteger(placeId) && placeId > 0) {
			await renderPrivateGame(placeId, ctx.signal)
		}
	},
})
