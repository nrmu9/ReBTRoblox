import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { backgroundScript, injectScript } from "@/core/messaging"
import { SETTINGS } from "@/feat/settings"
import { delay, getJson } from "@/core/util"
import { getPresences, type RobloxPresence } from "@/rbx/requests"

// Instant Join on a profile: waits for the person to be in a game you can see,
// then puts you in their server. It asks where they are again as soon as each
// answer is in, so it notices them joining within moments, then does what
// joining someone from Roblox's client does: it asks Roblox's join service to
// play with them, several times over a few seconds, which keeps a place for
// you in their server while the client starts, and launches the client
// straight into that server. A busy server fills in seconds, and the place
// kept is what gets you in.

/** The least time between two questions about where someone is. */
const ASK_GAP = 50
// Page: the button, the dialog that starts it, and the wait.

interface GameChoice {
	universeId: number
	rootPlaceId: number
	name: string
	icon: string | null
}

/** Whether a presence is someone in a game you can see, and in the chosen one if there is one. */
const joinable = (
	presence: RobloxPresence | undefined,
	game: GameChoice | null,
): presence is RobloxPresence =>
	!!presence &&
	presence.userPresenceType === 2 &&
	!!presence.gameId &&
	!!presence.placeId &&
	(!game || presence.universeId === game.universeId || presence.rootPlaceId === game.rootPlaceId)

/** Asks where `userId` is until they are somewhere joinable, or the wait is stopped. */
const waitForGame = async (userId: number, game: GameChoice | null, signal: AbortSignal) => {
	while (!signal.aborted) {
		const asked = Date.now()
		const [presence] = await getPresences([userId])

		if (signal.aborted) {
			return null
		}

		if (joinable(presence, game)) {
			return presence
		}

		await delay(Math.max(0, ASK_GAP - (Date.now() - asked)))
	}

	return null
}

// Launched by a deep link straight into the server, or with the setting off,
// by Roblox's own launcher, as its Join buttons do.
const join = (userId: number, presence: RobloxPresence) => {
	backgroundScript.send("instantJoinReserve", userId)

	if (SETTINGS.get("profile.instantJoinDeeplink")) {
		location.href = `roblox://experiences/start?placeId=${presence.placeId}&gameInstanceId=${encodeURIComponent(presence.gameId!)}`
	} else {
		injectScript.call("gamedetailsJoinServer", presence.placeId!, presence.gameId!)
	}
}

/** Games for the dialog's search, with their icons, as Roblox's own search box finds them. */
const searchGames = async (query: string, session: string): Promise<GameChoice[]> => {
	const json = await getJson(
		`https://apis.roblox.com/search-api/omni-search?searchQuery=${encodeURIComponent(query)}&sessionId=${session}&pageType=all`,
	)
	const games: GameChoice[] = []

	for (const group of json?.searchResults ?? []) {
		if (group?.contentGroupType !== "Game") {
			continue
		}

		for (const game of group.contents ?? []) {
			if (Number.isSafeInteger(game?.universeId) && Number.isSafeInteger(game?.rootPlaceId)) {
				games.push({
					universeId: game.universeId,
					rootPlaceId: game.rootPlaceId,
					name: String(game.name ?? ""),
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
		const icons = await getJson(
			`https://thumbnails.roblox.com/v1/games/icons?universeIds=${shown.map((game) => game.universeId).join(",")}&size=50x50&format=Png&isCircular=false`,
		)

		for (const item of icons?.data ?? []) {
			const game = shown.find((entry) => entry.universeId === item?.targetId)

			if (game && typeof item.imageUrl === "string") {
				game.icon = item.imageUrl
			}
		}
	}

	return shown
}

/** Roblox's own button state layer, which draws its hover and press. */
const stateLayer = () =>
	html`<div
		aria-hidden="true"
		class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
	></div>`

const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-medium height-1000 padding-x-medium"

/**
 * The dialog that starts a wait, built like Roblox's own: what it does, and a
 * game to wait for, if only one will do. Resolves with the choice, or false.
 */
const askToStart = (): Promise<{ game: GameChoice | null } | false> =>
	new Promise((resolve) => {
		const session = crypto.randomUUID()
		let chosen: GameChoice | null = null
		let searchTimer: ReturnType<typeof setTimeout> | undefined
		let lastQuery = ""

		const overlay = html`<div
			class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop btr-instant-join-overlay"
			data-state="open"
		>
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="btr-instant-join-title"
				class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-instant-join-dialog"
				data-size="Medium"
				tabindex="-1"
			>
				<div class="absolute foundation-web-dialog-close-container">
					<button
						type="button"
						class="foundation-web-close-affordance flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus bg-over-media-100 padding-small radius-circle btr-instant-join-close"
						aria-label="Close"
					>
						<span class="icon icon-regular-x size-[var(--icon-size-medium)]"></span>
					</button>
				</div>
				<div
					class="padding-x-xlarge padding-top-xlarge padding-bottom-xlarge flex flex-col gap-medium"
				>
					<h2 id="btr-instant-join-title" class="text-heading-small margin-none">Instant Join</h2>
					<p class="text-body-medium content-default margin-none">
						Waits for them to be in a game, then puts you in their server, keeping a place for you
						while Roblox starts. They need joins open to everyone, or you need to be friends.
					</p>
					<div class="flex flex-col gap-small">
						<label class="text-title-medium" for="btr-instant-join-search"
							>Only in this game</label
						>
						<div
							class="btr-instant-join-picked radius-medium bg-shift-100 flex items-center gap-medium"
							hidden
						>
							<img class="btr-instant-join-icon radius-small" alt="" />
							<span
								class="btr-instant-join-picked-name text-label-medium text-truncate-end text-no-wrap"
							></span>
							<button
								type="button"
								class="btr-instant-join-unpick flex stroke-none bg-none cursor-pointer radius-circle"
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
					</div>
				</div>
				<div class="padding-x-xlarge padding-bottom-xlarge flex flex-row gap-small">
					<button
						type="button"
						class="${BUTTON} bg-action-standard content-action-standard flex-1 btr-instant-join-cancel"
					>
						<span class="text-truncate-end text-no-wrap">Cancel</span>
					</button>
					<button
						type="button"
						class="${BUTTON} bg-action-emphasis content-action-emphasis flex-1 btr-instant-join-start"
					>
						<span class="text-truncate-end text-no-wrap">Start waiting</span>
					</button>
				</div>
			</div>
		</div>`

		for (const button of overlay.$findAll("button")) {
			button.prepend(stateLayer())
		}

		const search = overlay.$req<HTMLInputElement>(".btr-instant-join-search")
		const results = overlay.$req(".btr-instant-join-results")
		const picked = overlay.$req(".btr-instant-join-picked")

		const close = (answer: { game: GameChoice | null } | false) => {
			clearTimeout(searchTimer)
			document.removeEventListener("keydown", onKey, true)
			overlay.remove()
			resolve(answer)
		}

		const onKey = (ev: KeyboardEvent) => {
			if (ev.key === "Escape") {
				ev.stopPropagation()
				close(false)
			}
		}

		const pick = (game: GameChoice | null) => {
			chosen = game
			picked.hidden = !game
			search.hidden = !!game
			results.replaceChildren()

			if (game) {
				picked.$req<HTMLImageElement>(".btr-instant-join-icon").src = game.icon ?? ""
				picked.$req(".btr-instant-join-picked-name").textContent = game.name
			} else {
				search.value = ""
				search.focus()
			}
		}

		const showResults = (games: GameChoice[]) => {
			results.replaceChildren(
				...games.map((game) => {
					const item = html`<li role="option">
						<button
							type="button"
							class="btr-instant-join-result radius-medium flex items-center gap-medium width-full"
						>
							<img class="btr-instant-join-icon radius-small" alt="" src="${game.icon ?? ""}" />
							<span class="text-label-medium text-truncate-end text-no-wrap">${game.name}</span>
						</button>
					</li>`

					item.$req("button").$on("click", () => pick(game))
					return item
				}),
			)
		}

		search.$on("input", () => {
			clearTimeout(searchTimer)
			const query = search.value.trim()

			if (!query) {
				lastQuery = ""
				results.replaceChildren()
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

		overlay.$req(".btr-instant-join-unpick").$on("click", () => pick(null))
		overlay.$req(".btr-instant-join-close").$on("click", () => close(false))
		overlay.$req(".btr-instant-join-cancel").$on("click", () => close(false))
		overlay.$req(".btr-instant-join-start").$on("click", () => close({ game: chosen }))
		overlay.$on("mousedown", (ev: MouseEvent) => {
			if (ev.target === overlay) {
				close(false)
			}
		})
		document.addEventListener("keydown", onKey, true)

		document.body.append(overlay)
		search.focus()
	})

/**
 * Adds Instant Join beside the ... button on someone's profile, until
 * `signal` says the page moved on. Not on your own profile.
 */
export const initInstantJoin = (userId: number, signal: AbortSignal): void => {
	let waiting: AbortController | null = null
	const buttons = new Set<HTMLButtonElement>()

	// What every copy of the button shows: Roblox has one row for wide screens and one for narrow.
	let shown: { state: "idle" | "waiting" | "joining"; game: GameChoice | null } = {
		state: "idle",
		game: null,
	}

	const render = (state = shown.state, game = shown.game) => {
		shown = { state, game }

		for (const button of buttons) {
			button.dataset.state = state
			button.title =
				state === "waiting"
					? `Waiting for them to join ${game ? game.name : "a game"}. Click to stop`
					: state === "joining"
						? "Joining their server"
						: "Instant Join"
			button.setAttribute("aria-label", button.title)

			const icon = button.$req<HTMLImageElement>(".btr-instant-join-game")
			icon.hidden = !game?.icon
			icon.src = game?.icon ?? ""
		}
	}

	const stop = () => {
		waiting?.abort()
		waiting = null
		render("idle", null)
	}

	signal.addEventListener("abort", () => waiting?.abort(), { once: true })

	const start = async () => {
		if (waiting) {
			stop()
			return
		}

		const answer = await askToStart()

		if (!answer || signal.aborted) {
			return
		}

		waiting = new AbortController()
		render("waiting", answer.game)

		const presence = await waitForGame(userId, answer.game, waiting.signal)

		if (!presence) {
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
					class="btr-instant-join foundation-web-icon-button relative clip group/interactable focus-visible:outline-focus cursor-pointer flex items-center justify-center padding-none stroke-none select-none size-1000 radius-medium bg-action-standard"
				>
					<span
						class="icon icon-filled-play-large size-600 content-action-standard btr-instant-join-play"
					></span>
					<img class="btr-instant-join-game radius-small" alt="" hidden />
					<span class="btr-instant-join-spinner content-action-standard" aria-hidden="true"></span>
					<span
						class="icon icon-filled-x size-600 content-action-standard btr-instant-join-stop"
					></span>
				</button>
			</div>`

			const button = wrap.$req<HTMLButtonElement>("button")
			button.prepend(stateLayer())
			button.$on("click", () => void start())
			buttons.add(button)

			container.after(wrap)
			render()
		},
		{ signal },
	)
}
