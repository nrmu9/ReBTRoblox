import { html } from "@/core/html"
import { query } from "@/core/query"
import { formatNumber } from "@/core/util"
import { SETTINGS } from "@/feat/settings"
import { formatUrlName } from "@/pages/common"
import { RobloxApi } from "@/rbx/RobloxApi"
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
} from "@/feat/privateGames/data"
import { badgeRarity, playabilityText, statusIcon } from "@/feat/privateGames/status"
import { applyPageStyles } from "@/feat/privateGames/styles"
import { loadStore } from "@/feat/privateGames/store"

// Our page for a game Roblox won't show, at /private-games/<placeId>, an
// address Roblox answers with its error page. It is built from Roblox's own
// game page markup, styled by Roblox's own game page stylesheets (styles.ts),
// so it looks like the real thing: About with the description, stats and
// badges, and Store with the passes. There is no Play button, as the game
// can't be played: in its place is Roblox's reason why.

const ERROR_CONTENT = "#content > .request-error-page-content"

/** How many thumbnails the carousel shows, as many as Roblox's game page does. */
const THUMBNAIL_COUNT = 10

/** Badges shown at first, and how many more each See More shows, as Roblox's page does. */
const BADGES_SHOWN = 3
const BADGES_MORE = 10

/** Shows Roblox's error page again, as there is nothing of ours to show. */
const showErrorPage = () => {
	// The page code runs before there is a body, when the setting is off.
	document.$watch(">body", (body: HTMLElement) => body.classList.add("btr-private-game-none"))
	query(".btr-private-game-loading")?.remove()
}

const formatDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : null)

const creatorUrl = (creator: Creator) =>
	creator.type === "Group"
		? `https://www.roblox.com/communities/${creator.id}/${formatUrlName(creator.name)}`
		: `https://www.roblox.com/users/${creator.id}/profile`

// Roblox's verified badge, drawn rather than fetched.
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

// Where the Play button would be: Roblox's reason the game can't be played.
// A game Roblox calls playable can still be one it won't show you, such as
// one for some ages only, and its game page would only send you back here.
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

// Where Roblox has its Favorite button: how many have favorited the game, as
// Roblox used to show under the star. Favoriting a game you can't play isn't offered.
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
		slides[current].classList.remove("carousel-item-active")
		current = (current + step + slides.length) % slides.length
		slides[current].classList.add("carousel-item-active")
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

	controls.$on("click", ".carousel-controls-left", () => show(-1))
	controls.$on("click", ".carousel-controls-right", () => show(1))
	holder.append(controls)
}

const statsList = (game: GameInfo | null) => {
	const stats: [string, string | null][] = [
		["Active", game?.playing != null ? formatNumber(game.playing) : null],
		["Favorites", game?.favorites != null ? formatNumber(game.favorites) : null],
		["Visits", game?.visits != null ? formatNumber(game.visits) : null],
		["Created", formatDate(game?.created ?? null)],
		["Updated", formatDate(game?.updated ?? null)],
		["Server Size", game?.maxPlayers != null ? formatNumber(game.maxPlayers) : null],
		["Genre", game?.genre ?? null],
		["Subgenre", game?.subgenre ?? null],
	]

	const list = html`<ul class="border-top border-bottom game-stat-container"></ul>`

	for (const [label, value] of stats) {
		if (value) {
			list.append(
				html`<li class="game-stat">
					<p class="text-label text-overflow font-caption-header">${label}</p>
					<p class="text-lead font-caption-body">${value}</p>
				</li>`,
			)
		}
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
					<div class="font-header-2 badge-stats-info">${badgeRarity(badge.winRate)}</div>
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
		row.$req(".badge-image-container").append(html`<img src="${icon}" alt="" />`)
	}

	return row
}

const loadBadges = async (section: HTMLElement, universeId: number) => {
	const badges = await getBadges(universeId)

	if (!badges.length) {
		return
	}

	const json: any = await RobloxApi.thumbnails.getBadgeIcons
		.batch(badges.map((badge) => badge.id))
		.catch(() => null)
	const icons = new Map<number, string>(
		(Array.isArray(json?.data) ? json.data : []).map((x: any) => [x?.targetId, x?.imageUrl]),
	)

	const list = section.$req(".stack-list")
	const more = section.$req(".btr-private-badges-more")
	let shown = 0

	const showMore = (count: number) => {
		for (const badge of badges.slice(shown, shown + count)) {
			list.append(badgeRow(badge, icons.get(badge.id)))
		}

		shown = Math.min(badges.length, shown + count)
		more.hidden = shown >= badges.length
	}

	more.$on("click", "button", () => showMore(BADGES_MORE))
	showMore(BADGES_SHOWN)
	section.hidden = false
}

const tabs = (page: HTMLElement, universeId: number, place: PlaceInfo) => {
	let storeLoaded = false

	const select = (name: string) => {
		// forEach rather than for...of: Firefox can't iterate a DOM list from content code.
		page.$findAll(".rbx-tab").forEach((tab) => tab.classList.toggle("active", tab.id === `tab-${name}`))
		page.$findAll(".tab-pane").forEach((pane) => pane.classList.toggle("active", pane.id === name))

		if (name === "store" && !storeLoaded) {
			storeLoaded = true
			void loadStore(page.$req("#store"), universeId, place)
		}
	}

	page.$on("click", ".rbx-tab-heading", (event: Event) => {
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

	page.dataset.placeId = String(place.placeId)

	if (creator) {
		const byline = page.$req(".game-creator")
		byline.append(
			html`<span class="text-label">By</span>`,
			" ",
			html`<a class="text-name text-overflow" href="${creatorUrl(creator)}">${creator.name}</a>`,
		)

		if (creator.hasVerifiedBadge) {
			byline.append(verifiedBadge())
		}
	}

	page.$req(".game-buttons-container").prepend(statusBox(place, playability))

	const actions = page.$req(".favorite-follow-vote-share")

	if (game?.favorites != null) {
		actions.append(favoritesCount(game.favorites))
	}

	if (votes) {
		actions.append(votesPanel(votes))
	}

	const description = page.$req(".game-description-container")
	const footer = description.$req(".game-description-footer")

	if (maturity) {
		page.$req("#game-age-recommendation-container").append(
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

/** Draws the private game page for a place, in place of Roblox's error page. */
export const renderPrivateGame = async (placeId: number) => {
	if (renderedPlace === placeId) {
		return
	}
	renderedPlace = placeId

	if (!SETTINGS.get("gamedetails.privateGames")) {
		showErrorPage()
		return
	}

	document.$watch("#content", (content: HTMLElement) => {
		if (!content.$find(".btr-private-game-loading")) {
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
		// Roblox answers a private place's game address with a game page saying the
		// game isn't available, which has every stylesheet a game page has.
		applyPageStyles("game", async () => `/games/${placeId}`),
	])

	const creator = game?.creator ?? (await creatorFromPlace(place))
	const page = buildPage({ place, game, creator, playability, votes, maturity })

	document.title = `${place.name || "Experience"} - Roblox`
	history.replaceState(
		history.state,
		"",
		`${location.pathname.replace(/(\/private-games\/\d+).*$/i, "$1")}/${formatUrlName(place.name)}${location.search}${location.hash}`,
	)

	document.$watch(ERROR_CONTENT, (error: HTMLElement) => {
		query(".btr-private-game-loading")?.remove()
		error.replaceWith(page)

		void getThumbnails(universeId, THUMBNAIL_COUNT).then((images) =>
			carousel(page.$req(".game-details-carousel-container"), images, place.name),
		)
		void loadBadges(page.$req(".game-badges-list"), universeId)
		tabs(page, universeId, place)
	})
}
