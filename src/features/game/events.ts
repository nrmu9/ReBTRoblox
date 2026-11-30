import { defineFeature } from "@/runtime/define"
import { gameUniverseId } from "@/features/game/dom"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { delay, formatNumber, getJson } from "@/util"
import { clockFormat } from "@/util/clock"
import { loadIcons } from "@/features/game/icons"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { eventDay, eventTimeRange, parseEvents, pastEvents, type GameEvent } from "@/features/game/eventData"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { field } from "@/api/check"

const API = "https://apis.roblox.com/virtual-events"
const ROBLOX_EVENTS = ".virtual-event-game-details-container:not(.btr-past-events)"
/** Below this width Roblox shows its events two to a row, else three. */
const NARROW = 900
/** See More adds this many rows. */
const MORE_ROWS = 2
/** Counts are asked one at a time, this far apart. */
const COUNT_SPACING = 250

const counts = new Map<string, Promise<number | null>>()
let queue: Promise<unknown> = Promise.resolve()

const rsvpCount = (eventId: string): Promise<number | null> => {
	let count = counts.get(eventId)

	if (!count) {
		count = queue.then(async () => {
			const json = await getJson(`${API}/v1/virtual-events/${eventId}/rsvps/counters`)
			await delay(COUNT_SPACING)
			const going = field(json, "counters", "going")
			return typeof going === "number" ? going : null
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

const upcomingEvents = async (universeId: number): Promise<GameEvent[]> => {
	const fromRoblox = await waitForRobloxResponse((url) =>
		url.includes(`/virtual-events/v1/universes/${universeId}/virtual-events`),
	)

	return parseEvents(
		fromRoblox ??
			(await getJson(
				`${API}/v1/universes/${universeId}/virtual-events?fromUtc=${encodeURIComponent(new Date().toISOString())}`,
			)),
	)
}

const markRobloxCards = (universeId: number, signal: AbortSignal) => {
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
	const more = req<HTMLButtonElement>(section, ".btr-past-events-more")
	let shown = 0
	let perRow = 0

	// Roblox's grid sizes tiles from these, which it only sets while showing events of its own.
	const sizer = new ResizeObserver(() => {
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
	})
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
						req<HTMLImageElement>(card, "img").src = url
					}
				})
			},
			signal,
		)
	}

	on(more, "click", () => showMore(perRow * MORE_ROWS))
	return section
}

const placePast = (section: HTMLElement, signal: AbortSignal) => {
	// After Roblox's upcoming events, which can show up later than these.
	watch(
		".game-about-tab-container",
		(about) => {
			if (!section.isConnected) {
				about.prepend(section)
			}
		},
		{ signal, once: true },
	)

	watch(ROBLOX_EVENTS, (upcoming) => upcoming.after(section), { signal })
	signal.addEventListener("abort", () => section.remove(), { once: true })
}

export const addGameEvents = async (universeId: number, signal: AbortSignal) => {
	markRobloxCards(universeId, signal)

	const now = Date.now()
	const json = await getJson(
		`${API}/v2/universes/${universeId}/experience-events?endsBefore=${encodeURIComponent(new Date(now).toISOString())}&visibility=public&limit=40`,
	)
	const past = pastEvents(parseEvents(json), now)

	if (past.length && !signal.aborted) {
		placePast(pastSection(past, signal), signal)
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
