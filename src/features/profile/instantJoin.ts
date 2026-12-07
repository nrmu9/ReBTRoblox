import { games as gameCache, presence as presenceCache, thumbnails } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { backgroundScript, injectScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { api, isApiError, orNull } from "@/api"
import { delay } from "@/util"
import type { RobloxPresence } from "@/api/helpers"
import { readPresence } from "@/api/endpoints/presence"
import { field, isId } from "@/api/check"
import { button } from "@/ui/button"
import { dialog } from "@/ui/dialog"
import { spinner } from "@/ui/spinner"
import { stateLayer } from "@/ui/stateLayer"
import { loggedInUserPromise } from "@/runtime/user"
import { on } from "@/dom/events"
import { req } from "@/dom/query"

/** The least time between two presence asks, slowing the longer the wait goes on. */
const ASK_GAPS = [
	{ after: 0, gap: 50 },
	{ after: 2 * 60e3, gap: 250 },
	{ after: 10 * 60e3, gap: 1000 },
] as const
const HIDDEN_GAP = 1000
const GIVE_UP_AFTER = 30 * 60e3

/** How long to stop asking after Roblox says too many requests, as RoValra does. */
const RATE_LIMIT_PAUSE = 3000
const ERROR_PAUSES = [500, 1000, 2000, 5000, 10e3]

const askGap = (waited: number, hidden: boolean): number => {
	const gap = ASK_GAPS.findLast((step) => waited >= step.after)?.gap ?? ASK_GAPS[0].gap
	return hidden ? Math.max(gap, HIDDEN_GAP) : gap
}

// Roblox's realtime pushes for friends, which can beat the next ask.
const livePresence = new Set<(presence: RobloxPresence) => void>()
let listeningLive = false

const onLivePresence = (handler: (presence: RobloxPresence) => void, signal: AbortSignal) => {
	if (!listeningLive) {
		listeningLive = true
		injectScript.listen("robloxPresenceLive", (presences) => {
			if (Array.isArray(presences)) {
				for (const presence of presences.flatMap((entry) => readPresence(entry) ?? [])) {
					for (const handle of livePresence) {
						handle(presence)
					}
				}
			}
		})
	}

	livePresence.add(handler)
	signal.addEventListener("abort", () => livePresence.delete(handler), { once: true })
}

interface GameChoice {
	universeId: number
	rootPlaceId: number
	name: string
	icon: string | null
}

/** Where they are as the dialog opens: null out of a game, "hidden" when Roblox won't say which. */
type Current = GameChoice | "hidden" | null

/** In a server we can join. */
type JoinablePresence = RobloxPresence & { placeId: number; gameId: string }

const joinable = (
	presence: RobloxPresence | null | undefined,
	game: GameChoice | null,
): presence is JoinablePresence =>
	!!presence &&
	presence.userPresenceType === 2 &&
	!!presence.gameId &&
	!!presence.placeId &&
	(!game || presence.universeId === game.universeId || presence.rootPlaceId === game.rootPlaceId)

/** Null when stopped or given up on. */
const waitForGame = async (
	userId: number,
	game: GameChoice | null,
	signal: AbortSignal,
): Promise<JoinablePresence | null> => {
	const started = Date.now()
	const pushed = new AbortController()
	const stopped = AbortSignal.any([signal, pushed.signal])
	let found: JoinablePresence | null = null
	let errors = 0

	onLivePresence((presence) => {
		if (presence.userId === userId && joinable(presence, game)) {
			found = presence
			pushed.abort()
		}
	}, stopped)

	while (!stopped.aborted && Date.now() - started < GIVE_UP_AFTER) {
		const asked = Date.now()
		let presence: RobloxPresence | null = null
		let pause = 0

		// Asked directly, not through the shared batcher, whose short wait would delay each check.
		try {
			;[presence = null] = await api.presence.ofUsers({ userIds: [userId] })
			errors = 0
		} catch (err) {
			pause =
				isApiError(err) && err.status === 429
					? RATE_LIMIT_PAUSE
					: (ERROR_PAUSES[Math.min(errors++, ERROR_PAUSES.length - 1)] ?? 0)
		}

		if (found || stopped.aborted) {
			break
		}

		if (joinable(presence, game)) {
			found = presence
			break
		}

		const gap = Math.max(pause, askGap(Date.now() - started, document.hidden) - (Date.now() - asked))
		await delay(gap, stopped).catch(() => {})
	}

	pushed.abort()
	return signal.aborted ? null : found
}

const join = (userId: number, presence: JoinablePresence) => {
	backgroundScript.send("instantJoinReserve", userId)

	if (SETTINGS.get("profile.instantJoinDeeplink")) {
		location.href = `roblox://experiences/start?placeId=${presence.placeId}&gameInstanceId=${encodeURIComponent(presence.gameId)}`
	} else {
		injectScript.call("gamedetailsJoinServer", presence.placeId, presence.gameId)
	}
}

const searchGames = async (query: string, session: string): Promise<GameChoice[]> => {
	const groups = await orNull(api.search.omni({ query, sessionId: session, pageType: "all" }))
	const games: GameChoice[] = []

	for (const group of groups ?? []) {
		if (group.contentGroupType !== "Game") {
			continue
		}

		for (const game of group.contents) {
			const universeId = field(game, "universeId")
			const rootPlaceId = field(game, "rootPlaceId")

			if (Number.isSafeInteger(universeId) && Number.isSafeInteger(rootPlaceId)) {
				games.push({
					universeId: universeId as number,
					rootPlaceId: rootPlaceId as number,
					name: String(field(game, "name") ?? ""),
					icon: null,
				})
			}
		}

		if (games.length >= 6) {
			break
		}
	}

	const shown = games.slice(0, 6)

	if (shown.length) {
		const icons = await thumbnails.getMany(
			"GameIcon",
			shown.map((game) => game.universeId),
			"50x50",
			{ placeholders: true },
		)

		for (const game of shown) {
			const icon = icons.get(game.universeId)

			if (icon) {
				game.icon = icon
			}
		}
	}

	return shown
}

// A background, as an img without a source draws a broken image for a game without an icon.
const showIcon = (box: HTMLElement, game: GameChoice) => {
	box.style.backgroundImage = game.icon ? `url(${JSON.stringify(game.icon)})` : ""
}

const currentGame = async (userId: number): Promise<Current> => {
	const now = await presenceCache.get(userId, { fresh: true })

	if (now?.userPresenceType !== 2) {
		return null
	}

	const universeId = now.universeId ?? 0
	const rootPlaceId = now.rootPlaceId ?? 0

	if (!isId(universeId) && !isId(rootPlaceId)) {
		return "hidden"
	}

	const [info, icons] = isId(universeId)
		? await Promise.all([
				gameCache.get(universeId),
				thumbnails.getMany("GameIcon", [universeId], "50x50", { placeholders: true }),
			])
		: [null, null]

	return {
		universeId,
		rootPlaceId: info?.rootPlaceId || rootPlaceId,
		name: info?.name || now.lastLocation || "Their current game",
		icon: icons?.get(universeId) ?? null,
	}
}

const askToStart = (current: Promise<Current>): Promise<{ game: GameChoice | null } | false> =>
	new Promise((resolve) => {
		const session = crypto.randomUUID()
		let chosen: GameChoice | null = null
		let searchTimer: ReturnType<typeof setTimeout> | undefined
		let lastQuery = ""
		let answer: { game: GameChoice | null } | false = false

		const intro = html`<p class="text-body-medium content-default margin-none">
			Waits for them to be in a game, then puts you in their server. It keeps a place for you while
			Roblox starts. They need joins open to everyone, or you need to be friends.
		</p>`

		const picker = html`<div class="flex flex-col gap-small">
			<label class="text-title-medium" for="btr-instant-join-search">Only in this game</label>
			<div
				class="btr-instant-join-picked radius-medium bg-shift-100 flex items-center gap-medium"
				hidden
			>
				<span class="btr-instant-join-icon radius-small bg-shift-200"></span>
				<span
					class="btr-instant-join-picked-name text-label-medium text-truncate-end text-no-wrap"
				></span>
				<button
					type="button"
					class="btr-instant-join-unpick relative clip group/interactable flex stroke-none bg-none cursor-pointer radius-circle"
					aria-label="Any game"
				>
					<span class="icon icon-regular-x size-[var(--icon-size-small)]"></span>
				</button>
			</div>
			<input
				id="btr-instant-join-search"
				class="btr-instant-join-search radius-medium bg-shift-100 text-body-medium content-default"
				type="text"
				placeholder="Any game, or search for one"
				autocomplete="off"
			/>
			<ul
				class="btr-instant-join-results flex flex-col list-none margin-none padding-none"
				role="listbox"
			></ul>
			<p class="btr-instant-join-hidden text-body-small content-muted margin-none" hidden>
				They're in a game but don't show you which one.
			</p>
		</div>`

		const search = req<HTMLInputElement>(picker, ".btr-instant-join-search")
		const results = req(picker, ".btr-instant-join-results")
		const picked = req(picker, ".btr-instant-join-picked")
		const unpick = req(picker, ".btr-instant-join-unpick")
		unpick.prepend(stateLayer())

		const close = (chosenAnswer: { game: GameChoice | null } | false) => {
			answer = chosenAnswer
			void shown.close()
		}

		const shown = dialog({
			title: "Instant Join",
			body: [intro, picker],
			actions: [
				button({
					label: "Cancel",
					fill: true,
					className: "btr-instant-join-cancel",
					onClick: () => close(false),
				}),
				button({
					label: "Start waiting",
					variant: "emphasis",
					fill: true,
					className: "btr-instant-join-start",
					onClick: () => close({ game: chosen }),
				}),
			],
			size: "medium",
			className: "btr-instant-join-dialog",
			overlayClass: "btr-instant-join-overlay",
			initialFocus: search,
			onClose: () => {
				clearTimeout(searchTimer)
				resolve(answer)
			},
		})

		// Their game now, offered while nothing is picked or typed.
		let playing: HTMLElement | null = null

		const offerPlaying = () => {
			if (playing && !chosen && !search.value.trim()) {
				results.replaceChildren(playing)
			}
		}

		const pick = (game: GameChoice | null) => {
			chosen = game
			picked.hidden = !game
			search.hidden = !!game
			results.replaceChildren()

			if (game) {
				showIcon(req(picked, ".btr-instant-join-icon"), game)
				req(picked, ".btr-instant-join-picked-name").textContent = game.name
			} else {
				search.value = ""
				search.focus()
				offerPlaying()
			}
		}

		const result = (game: GameChoice) => {
			const item = html`<li role="option">
				<button
					type="button"
					class="btr-instant-join-result radius-medium flex items-center gap-medium width-full"
				>
					<span class="btr-instant-join-icon radius-small bg-shift-200"></span>
					<span class="text-label-medium text-truncate-end text-no-wrap">${game.name}</span>
				</button>
			</li>`

			showIcon(req(item, ".btr-instant-join-icon"), game)
			on(req(item, "button"), "click", () => pick(game))
			return item
		}

		const showResults = (games: GameChoice[]) => {
			results.replaceChildren(...games.map(result))
		}

		void current.then((game) => {
			if (game === "hidden") {
				req(picker, ".btr-instant-join-hidden").hidden = false
			} else if (game) {
				playing = result(game)
				req(playing, "button").append(
					html`<span class="margin-left-auto shrink-0 text-body-small content-muted"
						>Playing now</span
					>`,
				)
				offerPlaying()
			}
		})

		on(search, "input", () => {
			clearTimeout(searchTimer)
			const query = search.value.trim()

			if (!query) {
				lastQuery = ""
				results.replaceChildren()
				offerPlaying()
				return
			}

			searchTimer = setTimeout(async () => {
				lastQuery = query
				const games = await searchGames(query, session)

				// Only the answer to what is typed now.
				if (lastQuery === query && !chosen) {
					showResults(games)
				}
			}, 250)
		})

		on(unpick, "click", () => pick(null))
	})

/** Not on your own profile. */
export const initInstantJoin = (userId: number, signal: AbortSignal): void => {
	let waiting: AbortController | null = null
	const buttons = new Set<HTMLButtonElement>()

	// Shared by every copy: Roblox has one row for wide screens and one for narrow.
	let shown: { state: "idle" | "waiting" | "joining"; game: GameChoice | null } = {
		state: "idle",
		game: null,
	}

	const render = (state = shown.state, game = shown.game) => {
		shown = { state, game }

		for (const button of buttons) {
			button.dataset["state"] = state
			button.title =
				state === "waiting"
					? `Waiting for them to join ${game ? game.name : "a game"}. Click to stop`
					: state === "joining"
						? "Joining their server"
						: "Instant Join: join their server the moment they're in a game, often faster than a normal join"
			button.setAttribute("aria-label", button.title)

			const icon = req<HTMLImageElement>(button, ".btr-instant-join-game")
			icon.hidden = !game?.icon
			icon.src = game?.icon ?? ""
		}
	}

	const stop = () => {
		waiting?.abort()
		waiting = null
		render("idle", null)
	}

	// Taken away too, as turning the setting off stops it without a page change.
	signal.addEventListener(
		"abort",
		() => {
			waiting?.abort()
			for (const button of buttons) {
				button.closest(".btr-instant-join-wrap")?.remove()
			}
		},
		{ once: true },
	)

	// Asked again after a while, as they may have moved on.
	let looked: { at: number; game: Promise<Current> } | null = null

	const lookUp = () => {
		if (!looked || Date.now() - looked.at > 10e3) {
			looked = { at: Date.now(), game: currentGame(userId).catch(() => null) }
		}

		return looked.game
	}

	const start = async () => {
		if (waiting) {
			stop()
			return
		}

		// Waited on briefly, so the dialog mostly opens with their game already in it.
		const current = lookUp()
		await Promise.race([current, delay(500)])

		if (signal.aborted) {
			return
		}

		const answer = await askToStart(current)

		if (!answer || signal.aborted) {
			return
		}

		waiting = new AbortController()
		render("waiting", answer.game)

		const mine = waiting
		const presence = await waitForGame(userId, answer.game, mine.signal)

		if (!presence) {
			// Given up on after a long wait, rather than stopped.
			if (waiting === mine) {
				stop()
			}

			return
		}

		waiting = null
		render("joining", answer.game)
		join(userId, presence)
		setTimeout(() => !waiting && render("idle", null), 4000)
	}

	watch(
		".user-profile-header .button-container",
		(container) => {
			const row = container.parentElement

			if (!row || row.querySelector(":scope > .btr-instant-join-wrap")) {
				return
			}

			const wrap = html`<div class="btr-instant-join-wrap">
				<button
					type="button"
					class="btr-instant-join foundation-web-icon-button relative clip group/interactable focus-visible:outline-focus cursor-pointer flex items-center justify-center padding-none stroke-none select-none size-1000 radius-medium bg-action-standard content-action-standard"
				>
					<span class="btr-instant-join-glyph">
						<span class="btr-glyph btr-glyph-bolt btr-instant-join-bolt"></span>
						<img class="btr-instant-join-game radius-small" alt="" hidden />
						<span class="icon icon-filled-x size-600 btr-instant-join-stop"></span>
					</span>
					<span class="btr-instant-join-label text-label-medium text-no-wrap" aria-hidden="true">
						<span data-for="idle">Instant Join</span>
						<span data-for="waiting">Waiting…</span>
						<span data-for="joining">Joining…</span>
						<span data-for="stop">Stop waiting</span>
					</span>
				</button>
			</div>`

			const button = req<HTMLButtonElement>(wrap, "button")
			button.prepend(stateLayer())
			req(button, ".btr-instant-join-stop").before(spinner(20, "btr-instant-join-spinner"))
			on(button, "click", () => void start())
			// Looked up on the way to a click, so it's usually known by then.
			on(button, "pointerenter", () => {
				if (!waiting) {
					void lookUp()
				}
			})
			buttons.add(button)

			container.after(wrap)
			render()
		},
		{ signal },
	)
}

// Roblox's own header, so it doesn't depend on the profile layout.
export const instantJoinFeature = defineFeature({
	id: "instantJoin",
	settings: "profile.instantJoin",
	pages: "profile",
	async run({ params, signal }) {
		const userId = Number(params[0])
		const own = await loggedInUserPromise

		if (isId(userId) && own !== userId && !signal.aborted) {
			initInstantJoin(userId, signal)
		}
	},
})
