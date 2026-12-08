import { defineFeature, type FeatureContext } from "@/runtime/define"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { req } from "@/dom/query"
import { GAME, gameMeta } from "@/features/game/dom"
import { formatUrlName } from "@/util"
import { redirectEvents } from "@/dom/elements"
import { on } from "@/dom/events"

// Servers first, then the description in its own box, then the rest of the about tab.

/** Wraps the description and recommendations so the layout can move them out of React's tree. */
export const gameReactHooksFeature = defineFeature({
	id: "gameReactHooks",
	pages: "gamedetails",
	page: { name: "gamedetails", eager: true },
})

const BODY_CLASS = "btr-gamedetails"

const moveTabs = (ctx: FeatureContext, page: HTMLElement) => {
	ctx.watch<HTMLElement>(
		"#tab-about",
		(aboutTab) =>
			ctx.watch<HTMLElement>(
				"#tab-game-instances",
				(gameTab) => {
					req(aboutTab, ".text-lead").textContent = "Recommended"

					aboutTab.classList.remove("active")
					gameTab.classList.add("active")

					const parent = aboutTab.parentElement!
					parent.append(aboutTab)
					parent.prepend(gameTab)
				},
				{ root: page, once: true },
			),
		{ root: page, once: true },
	)

	ctx.watch("#game-instances", (games) => games.classList.add("active"), { root: page, once: true })
	ctx.watch("#about", (about) => about.classList.remove("active"), { root: page, once: true })
}

/** Keeps the tabs out of view until Roblox has drawn what goes above them. */
const LOADING_CLASS = "btr-mid-loading"
const ABOUT_WAIT = 5000

const moveReactAbout = (ctx: FeatureContext, main: HTMLElement, mid: HTMLElement, parent: HTMLElement) => {
	mid.append(parent)

	ctx.watch<HTMLElement>(
		"#btr-description-wrapper",
		(description) => {
			main.append(description)
			mid.classList.remove(LOADING_CLASS)
			redirectEvents(description, parent)
		},
		{ root: parent, once: true },
	)

	ctx.watch<HTMLElement>(
		"#btr-recommendations-wrapper",
		(recommendations) => {
			req(document, "#about").append(recommendations)
			redirectEvents(recommendations, parent)
		},
		{ root: parent, once: true },
	)
}

const moveLegacyAbout = (ctx: FeatureContext, page: HTMLElement, mid: HTMLElement) => {
	ctx.watch(
		"#about",
		(about) =>
			ctx.watch<HTMLElement>(
				"*",
				(child) => {
					if (child.id === "private-server-container-about-tab") {
						child.style.display = "none"
					} else if (child.id !== "recommended-games-container") {
						mid.append(child)
					}
				},
				{ root: about },
			),
		{ root: page, once: true },
	)
}

const moveContent = (ctx: FeatureContext, page: HTMLElement) => {
	const main = html`<div class="col-xs-12 btr-game-main-container section-content">
		<div class="placeholder-main"></div>
	</div>`
	const mid = html`<div class="col-xs-12 btr-mid-container ${LOADING_CLASS}"></div>`

	setTimeout(() => mid.classList.remove(LOADING_CLASS), ABOUT_WAIT)

	ctx.watch(
		".game-main-content",
		(content) => {
			content.classList.remove("section-content")
			content.before(main)
			main.after(mid)
			req(main, ".placeholder-main").replaceWith(content)
		},
		{ root: page, once: true },
	)

	ctx.watch<HTMLElement>(
		".game-about-container,#game-details-about-tab-container",
		(about) => {
			if (about.id === "game-details-about-tab-container") {
				ctx.watch<HTMLElement>(
					"#game-details-about-tab-container",
					(parent) => moveReactAbout(ctx, main, mid, parent),
					{ root: page, once: true },
				)
			} else {
				main.append(about)
				mid.classList.remove(LOADING_CLASS)
				moveLegacyAbout(ctx, page, mid)
			}
		},
		{ root: page, once: true },
	)

	ctx.watch(
		".tab-content",
		(tabs) => {
			tabs.classList.add("section")

			ctx.watch(
				".tab-pane",
				(pane) => {
					if (pane.id !== "about") {
						pane.classList.add("section-content")
					}
				},
				{ root: tabs },
			)
		},
		{ root: page, once: true },
	)
}

export const gameLayoutFeature = defineFeature({
	id: "gameLayout",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const body = await ctx.waitFor("body")

		if (body) {
			body.classList.add(BODY_CLASS)
			ctx.signal.addEventListener("abort", () => body.classList.remove(BODY_CLASS), { once: true })
		}

		const page = await ctx.waitFor<HTMLElement>(GAME.page)

		if (page) {
			moveTabs(ctx, page)
			moveContent(ctx, page)
		}
	},
})

/** A place that isn't its game's start place links to the start place. */
export const universeBoxFeature = defineFeature({
	id: "universeBox",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const meta = await gameMeta(ctx)

		if (!meta || meta.dataset["placeId"] === meta.dataset["rootPlaceId"]) {
			return
		}

		const rootPlaceId = meta.dataset["rootPlaceId"]
		const rootPlaceName = meta.dataset["placeName"] ?? ""

		const box = html` <div class="section-content btr-universe-box">
			This place is part of
			<a
				class="btr-universe-name text-link"
				href="/games/${rootPlaceId}/${formatUrlName(rootPlaceName)}"
				>${rootPlaceName || "..."}</a
			>
			<div class="btr-universe-visit-button">
				<a class="btn-secondary-md">Play</a>
			</div>
		</div>`

		on(req(box, ".btr-universe-visit-button"), "click", () => {
			injectScript.call("gamedetailsPlayGame", Number(rootPlaceId))
		})

		// The layout makes the main box, whichever comes first.
		const main = await ctx.waitFor(GAME.mainContainer)
		main?.before(box)
	},
})
