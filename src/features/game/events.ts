import type { UniverseId } from "@/api/ids"
import { defineFeature } from "@/runtime/define"
import { gameUniverseId } from "@/features/game/dom"
import { waitFor, watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { api, orNull } from "@/api"
import { delay, formatNumber } from "@/util"
import { clockFormat } from "@/util/clock"
import { loadIcons } from "@/features/game/icons"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { eventDay, eventTimeRange, parseEvents, pastEvents, type GameEvent } from "@/features/game/eventData"
import { readEvents } from "@/api/endpoints/events"
import { on } from "@/dom/events"
import { req } from "@/dom/query"

const PAST_LIMIT = 40
const DESCRIPTION = "#btr-description-wrapper, .game-description-container"
const DESCRIPTION_WAIT = 3000
const ROBLOX_EVENTS = ".virtual-event-game-details-container:not(.btr-past-events)"
/** Below this width Roblox shows two events per row instead of three. */
const NARROW = 900
const MORE_ROWS = 2
/** Counts are fetched one at a time with this gap between them. */
const COUNT_SPACING = 250

const counts = new Map<string, Promise<number | null>>()
let queue: Promise<unknown> = Promise.resolve()

const rsvpCount = (eventId: string): Promise<number | null> => {
	let count = counts.get(eventId)

	if (!count) {
		count = queue.then(async () => {
			const going = await orNull(api.events.going({ eventId }))
			await delay(COUNT_SPACING)
			return going
		})
		queue = count
		counts.set(eventId, count)
	}

	return count
}

const countLabel = (eventId: string, signal: AbortSignal) => {
	const label = html`<span class="btr-event-rsvps" hidden
		><span class="info-label icon-playing-counts-gray"></span
		><span class="info-label playing-counts-label"></span
	></span>`

	void rsvpCount(eventId).then((going) => {
		if (going === null || signal.aborted) {
			return
		}

		label.hidden = false
		label.title = `${formatNumber(going)} going`
		req(label, ".playing-counts-label").textContent = formatNumber(going)
	})

	return label
}

const upcomingEvents = async (universeId: UniverseId): Promise<GameEvent[]> => {
	const fromRoblox = await waitForRobloxResponse((url) =>
		url.includes(`/virtual-events/v1/universes/${universeId}/virtual-events`),
	)

	return parseEvents(
		fromRoblox
			? readEvents(fromRoblox)
			: await orNull(api.events.upcoming({ universeId, from: new Date() })),
	)
}

const markRobloxCards = (universeId: UniverseId, signal: AbortSignal) => {
	const known = upcomingEvents(universeId)

	watch(
		`${ROBLOX_EVENTS} li.experience-events-tile`,
		(card) => {
			const footer = card.querySelector("[data-testid='game-tile-stats-text-footer']")

			if (!/^\d+$/.test(card.id) || !footer || footer.querySelector(".btr-event-rsvps")) {
				return
			}

			footer.classList.add("btr-event-footer")
			footer.append(countLabel(card.id, signal))

			void known.then((events) => {
				const event = events.find((item) => item.id === card.id)
				const pill = card.querySelector<HTMLElement>(".game-card-text-pill")

				if (event && pill) {
					pill.title = eventTimeRange(event.start, event.end, clockFormat(), Date.now())
				}
			})
		},
		{ signal },
	)
}

const pastCard = (event: GameEvent, signal: AbortSignal) => {
	const card = html`<li
		class="list-item hover-game-tile experience-events-tile image-overlay contained-tile btr-past-event"
	>
		<div class="featured-game-container game-card-container">
			<a class="game-card-link" href="https://www.roblox.com/events/${event.id}">
				<div class="featured-game-icon-container">
					<span class="thumbnail-2d-container brief-game-icon"><img alt="${event.title}" /></span>
					<div class="game-card-text-pill">
						<div class="game-card-info">${eventDay(new Date(event.start), Date.now())}</div>
					</div>
				</div>
				<div class="info-container">
					<div class="info-metadata-container">
						<div class="game-card-name game-name-title" title="${event.title}">
							${event.title}
						</div>
						<div class="wide-game-tile-metadata">
							<div class="base-metadata">
								<div class="game-card-info btr-event-footer">
									<span class="info-label text-overflow">${event.subtitle}</span>
								</div>
								<div class="game-card-info btr-event-when">
									<span class="info-label text-overflow"
										>${eventTimeRange(event.start, event.end, clockFormat(), Date.now())}</span
									>
								</div>
							</div>
						</div>
					</div>
				</div>
			</a>
		</div>
	</li>`

	req(card, ".btr-event-footer").append(countLabel(event.id, signal))
	return card
}

const pastSection = (events: GameEvent[], signal: AbortSignal) => {
	const section = html`<div class="virtual-event-game-details-container btr-past-events">
		<div class="container-header"><h3>Past events</h3></div>
		<div class="stack">
			<div class="game-grid wide-game-tile-game-grid game-details-page-events-grid"></div>
		</div>
		<button type="button" class="btn-full-width btn-control-md btr-past-events-more" hidden>
			See More
		</button>
	</div>`

	const grid = req(section, ".game-details-page-events-grid")
	const more = req(section, "button.btr-past-events-more")
	let shown = 0
	let perRow = 0

	// Roblox's grid sizes tiles from these, which it only sets while showing events of its own.
	const size = () => {
		const robloxGrid = document.querySelector<HTMLElement>(
			`${ROBLOX_EVENTS} .game-details-page-events-grid`,
		)
		perRow =
			Number(robloxGrid?.style.getPropertyValue("--items-per-row")) ||
			(grid.clientWidth < NARROW ? 2 : 3)

		grid.style.setProperty("--items-per-row", String(perRow))
		grid.style.setProperty("--home-feed-width", `${grid.clientWidth}px`)

		// The first row waits until it is known how many fit in one.
		if (!shown && grid.clientWidth) {
			showMore(perRow)
		}
	}

	const sizer = new ResizeObserver(size)
	sizer.observe(grid)
	signal.addEventListener("abort", () => sizer.disconnect(), { once: true })

	const showMore = (count: number) => {
		const page = events.slice(shown, shown + count)
		const cards = page.map((event) => pastCard(event, signal))
		grid.append(...cards)
		shown += page.length
		more.hidden = shown >= events.length

		void loadIcons(
			"event",
			page.map((event) => event.thumbnailId).filter(Boolean),
			(id, url) => {
				page.forEach((event, index) => {
					const card = cards[index]

					if (event.thumbnailId === id && card) {
						req(card, "img").src = url
					}
				})
			},
			signal,
		)
	}

	on(more, "click", () => showMore(perRow * MORE_ROWS))
	return { section, size }
}

const placePast = async (events: GameEvent[], signal: AbortSignal) => {
	// Drawn late by Roblox, and it would push these down.
	await waitFor(DESCRIPTION, { timeout: DESCRIPTION_WAIT, signal })

	if (signal.aborted) {
		return
	}

	const { section, size } = pastSection(events, signal)

	// After Roblox's upcoming events, which can show up later than these.
	watch(
		".game-about-tab-container",
		(about) => {
			if (!section.isConnected) {
				about.prepend(section)
				size()
			}
		},
		{ signal, once: true },
	)

	watch(
		ROBLOX_EVENTS,
		(upcoming) => {
			upcoming.after(section)
			size()
		},
		{ signal },
	)
	signal.addEventListener("abort", () => section.remove(), { once: true })
}

export const addGameEvents = async (universeId: UniverseId, signal: AbortSignal) => {
	markRobloxCards(universeId, signal)

	const now = Date.now()
	const json = await orNull(api.events.past({ universeId, before: new Date(now), limit: PAST_LIMIT }))
	const past = pastEvents(parseEvents(json), now)

	if (past.length && !signal.aborted) {
		await placePast(past, signal)
	}
}

export const gameEventsFeature = defineFeature({
	id: "gameEvents",
	settings: ["gamedetails.enabled", "gamedetails.gameEvents"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const universeId = await gameUniverseId(ctx)

		if (universeId) {
			await addGameEvents(universeId, ctx.signal)
		}
	},
})
