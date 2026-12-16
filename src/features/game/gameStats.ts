import type { PlaceId, UniverseId } from "@/api/ids"
import { api, orNull } from "@/api"
import { games as gameCache } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { waitFor } from "@/dom/watch"
import { gameUniverseId, routePlaceId } from "@/features/game/dom"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { getPresenceHistory } from "@/features/activity/presence"
import { formatDuration, segmentEnd } from "@/features/activity/shared"
import { clockFormat } from "@/util/clock"
import { createSettler, pageNumber, rampValue } from "@/features/game/liveSample"
import { getCachedServerLocation, getServerDetails, regionLabel } from "@/features/servers/serverDetails"
import { isFullStatus } from "@/features/servers/format"
import { formatNumber, must } from "@/util"
import { loggedInUserPromise } from "@/runtime/user"
import { on } from "@/dom/events"
import { closestTo, req } from "@/dom/query"
import { dateFormat } from "@/util/date"
import { MINUTE, SECOND } from "@/util/time"
import { Presence } from "@/api/enums"

/** The latest numbers, which the exact counts read too so neither undoes the other. */
export const liveCounts: { visits: number | null } = { visits: null }

// Visits move every few seconds on a busy game, so sooner shows nothing new.
const LIVE_EVERY = 10 * SECOND
// The counts only start moving at the second sample, so that one comes early.
const SECOND_AFTER = 3 * SECOND
// Roblox takes a moment to count the user's own vote or favorite.
const AFTER_CLICK = 1.5 * SECOND
const ROLL = 800
// The player count changes about once a minute, in jumps.
const GLIDE = 8 * SECOND

const compact = (value: number) =>
	value < 1e4
		? formatNumber(value)
		: `${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)}+`

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

class LiveCount {
	private target: number | null = null
	private shown: number | null = null
	private frame = 0

	constructor(
		private readonly find: () => HTMLElement | null,
		private readonly format: (value: number) => string,
		// Written before the text, for the exact counts that read it.
		private readonly onValue?: (value: number, element: HTMLElement) => void,
	) {}

	/** What is on screen, counting what Roblox drew before the first sample. */
	current(): number | null {
		const element = this.find()
		return this.shown ?? (element && (pageNumber(element.title) ?? pageNumber(element.textContent)))
	}

	/** Roblox changes the number itself on a click, so what we last wrote no longer holds. */
	forget() {
		cancelAnimationFrame(this.frame)
		this.shown = null
		this.target = null
	}

	set(value: number, duration = ROLL) {
		const element = this.find()

		if (!element) {
			return
		}

		if (value === this.target) {
			return
		}

		// Starts from what is on screen, which is partway there when a new value arrives mid-count.
		const from = this.current() ?? value
		this.target = value
		cancelAnimationFrame(this.frame)

		if (from === value || still() || document.visibilityState !== "visible") {
			this.write(element, value)
			return
		}

		// Digits of one width, so the number doesn't shake as it counts.
		element.style.fontVariantNumeric = "tabular-nums"

		// Visits creep up all the time and would never lose the tint.
		if (duration <= GLIDE) {
			element.animate(
				{ color: [value > from ? "#3fb950" : "#f85149", getComputedStyle(element).color] },
				{ duration: Math.max(1200, duration), easing: "ease-in" },
			)
		}

		const started = performance.now()

		const step = () => {
			const current = rampValue(from, value, performance.now() - started, duration)
			this.write(element, current)

			if (current !== value) {
				this.frame = requestAnimationFrame(step)
			}
		}

		step()
	}

	private write(element: HTMLElement, value: number) {
		this.shown = value
		this.onValue?.(value, element)
		const text = this.format(value)

		if (element.textContent !== text) {
			element.textContent = text
		}
	}
}

const startLiveStats = (universeId: UniverseId, exact: boolean, signal: AbortSignal) => {
	const format = (value: number) => (exact ? formatNumber(value) : compact(value))
	const vote = (id: string) =>
		new LiveCount(
			() => document.querySelector<HTMLElement>(id),
			format,
			// The exact counts read the title, so it moves first.
			(value, element) => element.setAttribute("title", String(value)),
		)

	const counts = {
		playing: new LiveCount(
			() => document.querySelector(".game-stat-container .game-stat:first-child .text-lead"),
			formatNumber,
		),
		favorites: new LiveCount(
			() => document.querySelector("[data-testid='game-favorites-count']"),
			format,
		),
		visits: new LiveCount(
			() => document.querySelector("#game-visits-count"),
			format,
			(value, element) => {
				liveCounts.visits = value
				// Compact visits hardly ever change, so the exact number is on hover.
				if (!exact) {
					element.title = formatNumber(value)
				}
			},
		),
		up: vote("#vote-up-text"),
		down: vote("#vote-down-text"),
	}

	const settle = {
		playing: createSettler(),
		favorites: createSettler(),
		up: createSettler(),
		down: createSettler(),
	}
	const refresh = async () => {
		const [game, votes] = await Promise.all([
			gameCache.get(universeId, { fresh: true }),
			orNull(api.games.votes({ universeIds: [universeId] })),
		])

		const now = Date.now()
		const vote = votes?.find((entry) => entry.id === universeId)

		if (game) {
			if (game.playing !== null && Number.isSafeInteger(game.playing)) {
				counts.playing.set(settle.playing(game.playing, now), GLIDE)
			}

			if (game.favoritedCount !== null && Number.isSafeInteger(game.favoritedCount)) {
				counts.favorites.set(settle.favorites(game.favoritedCount, now))
			}

			// Visits only go up, so an older cache's lower count is ignored.
			if (
				game.visits !== null &&
				Number.isSafeInteger(game.visits) &&
				game.visits > (counts.visits.current() ?? 0)
			) {
				// Longer than until the next sample, so the count never stops between them.
				counts.visits.set(game.visits, LIVE_EVERY * 2)
			}
		}

		if (vote && Number.isSafeInteger(vote.upVotes) && Number.isSafeInteger(vote.downVotes)) {
			const up = settle.up(vote.upVotes, now)
			const down = settle.down(vote.downVotes, now)
			counts.up.set(up)
			counts.down.set(down)

			const bar = document.querySelector<HTMLElement>(".vote-percentage")

			if (bar && up + down) {
				bar.style.width = `${Math.round((up / (up + down)) * 100)}%`
			}
		}
	}

	let timer: ReturnType<typeof setInterval> | undefined

	const run = () => {
		clearInterval(timer)

		if (document.visibilityState === "visible") {
			timer = setInterval(refresh, LIVE_EVERY)
		}
	}

	document.addEventListener(
		"visibilitychange",
		() => {
			if (document.visibilityState === "visible") {
				void refresh()
			}
			run()
		},
		{ signal },
	)
	signal.addEventListener("abort", () => clearInterval(timer), { once: true })

	document.addEventListener(
		"click",
		(ev) => {
			if (closestTo(ev.target, ".upvote, .downvote, .favorite-button")) {
				setTimeout(() => {
					for (const name of ["up", "down", "favorites"] as const) {
						counts[name].forget()
						settle[name] = createSettler()
					}
					void refresh()
				}, AFTER_CLICK)
			}
		},
		{ signal, capture: true },
	)

	void refresh()
	setTimeout(refresh, SECOND_AFTER)
	run()
}

const sessionsIn = async (placeId: PlaceId) => {
	const userId = await loggedInUserPromise

	if (userId <= 0) {
		return []
	}

	const segments = await getPresenceHistory(userId)
	const sessions: Array<(typeof segments)[number] & { end: number }> = []

	segments.forEach((segment, index) => {
		const end = segmentEnd(segments, index, false)

		if (segment.type === Presence.InGame && segment.placeId === placeId && end > segment.from) {
			sessions.push(Object.assign({ end }, segment))
		}
	})

	return sessions
}

const when = (at: number) => dateFormat(new Date(at), `MMM D, ${clockFormat()}`)

const addPlaytime = async (placeId: PlaceId, signal: AbortSignal) => {
	const sessions = await sessionsIn(placeId)
	const total = sessions.reduce((sum, session) => sum + session.end - session.from, 0)

	if (total < MINUTE) {
		return
	}

	const last = must(sessions.at(-1), "last session")
	const stat = html`<li class="game-stat btr-playtime">
		<p class="text-label text-overflow font-caption-header">Your Playtime</p>
		<p class="text-lead font-caption-body">${formatDuration(total)}</p>
	</li>`

	stat.title = `${sessions.length === 1 ? "1 session" : `${sessions.length} sessions`}, last on ${when(last.from)}`

	void waitFor(".game-stat-container", { signal }).then((list) => {
		if (list && !list.querySelector(".btr-playtime")) {
			list.append(stat)
		}
	})
}

const addRecentServers = async (placeId: PlaceId, signal: AbortSignal) => {
	const sessions = await sessionsIn(placeId)
	const servers = new Map<string, { from: number; time: number }>()

	for (const session of sessions.toReversed()) {
		if (!session.gameId) {
			continue
		}

		const server = servers.get(session.gameId) ?? { from: session.from, time: 0 }
		server.time += session.end - session.from
		servers.set(session.gameId, server)
	}

	const recent = [...servers].slice(0, 4)

	if (!recent.length) {
		return
	}

	const section = html`<div class="stack server-list-section btr-recent-servers">
		<div class="container-header">
			<div class="server-list-container-header">
				<h2 class="server-list-header">Your Recent Servers</h2>
			</div>
		</div>
		<ul class="card-list rbx-public-game-server-item-container"></ul>
	</div>`

	const list = req(section, "ul")

	for (const [jobId, server] of recent) {
		const card = html`<li class="rbx-public-game-server-item col-md-3 col-sm-4 col-xs-6">
			<div class="card-item card-item-public-server">
				<div class="rbx-public-game-server-details game-server-details">
					<div class="text-info rbx-game-status rbx-public-game-server-status text-overflow"></div>
					<span data-placeid="${placeId}">
						<button
							type="button"
							class="btn-full-width btn-control-xs rbx-public-game-server-join game-server-join-btn btn-primary-md btn-min-width"
						>
							Join
						</button>
					</span>
					<div class="server-id-text text-info xsmall">
						ID: ${jobId.split("-").slice(1, 3).join("-")}
					</div>
				</div>
			</div>
		</li>`

		const status = req(card, ".rbx-game-status")
		const join = req(card, "button")
		const lines = [`Joined ${when(server.from)}`, `Played ${formatDuration(server.time)}`]

		const show = (state: string) => {
			const region = regionLabel(getCachedServerLocation(jobId))
			status.textContent = [...lines, state, ...(region ? [`Region: ${region}`] : [])].join("\n")
		}

		show("Checking…")

		// A server still up answers with an address, even one no table places; one that has ended does not.
		getServerDetails(placeId, jobId, (details) => {
			const full = details.kind === "refused" && isFullStatus(details.status)
			const up = details.kind !== "refused" || full
			show(up ? (full ? "Running, full" : "Still running") : "Ended")
			join.disabled = !up

			// Only a running server gets Share, which follows this id.
			if (up) {
				join.dataset["btrInstanceId"] = jobId
			}
		})

		on(join, "click", (ev: MouseEvent) => {
			ev.preventDefault()
			injectScript.call("gamedetailsJoinServer", placeId, jobId)
		})

		list.append(card)
	}

	void waitFor("#rbx-friends-running-games", { signal }).then((friends) => {
		if (friends && !document.querySelector(".btr-recent-servers")) {
			friends.before(section)
		}
	})
}

export const liveStatsFeature = defineFeature({
	id: "liveStats",
	settings: "gamedetails.liveStats",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const universeId = await gameUniverseId(ctx)

		if (universeId && !ctx.signal.aborted) {
			startLiveStats(universeId, ctx.settings.get("gamedetails.exactCounts"), ctx.signal)
		}
	},
})

export const yourPlaytimeFeature = defineFeature({
	id: "yourPlaytime",
	settings: ["gamedetails.yourPlaytime", "profile.lastSeen"],
	pages: "gamedetails",
	live: false,
	run: (ctx) => addPlaytime(routePlaceId(ctx), ctx.signal),
})

export const recentServersFeature = defineFeature({
	id: "recentServers",
	settings: ["gamedetails.yourPlaytime", "profile.lastSeen"],
	pages: "gamedetails",
	live: false,
	run: (ctx) => addRecentServers(routePlaceId(ctx), ctx.signal),
})
