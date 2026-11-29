import { waitFor, watch } from "@/core/hook"
import { html } from "@/core/html"
import type { ServerDetails, ServerLocation } from "@/core/messages"
import { delay, getJson } from "@/core/util"
import { getCachedServerDetails, getServerDetails, lookUpJoin } from "@/feat/serverDetails"
import { formatUptime, parseLaunch, SERVER_BLOCK_TEXT, serverBlock, type Launch } from "@/feat/servers/format"
import { SETTINGS } from "@/feat/settings"
import { getPresences, getUsers } from "@/rbx/requests"

// What Am I Joining: when Roblox's launcher starts the client, says which
// server you're going to, in Roblox's own loading dialog. The launcher opens
// the client through a hidden iframe#gamelaunch whose link names the join, so
// watching for that frame sees every launch from any page without touching
// it: the join goes ahead exactly as Roblox started it. Roblox closes its
// dialog as soon as the client answers, so the info then stays in a dialog of
// ours, built the same way, until you close it.

/** Roblox's loading dialog, a Foundation dialog Roblox's launcher draws as the client starts. */
const ROBLOX_DIALOG = ".foundation-web-dialog-overlay > .download-dialog"
/** Roblox's dialog shows a spinner while it waits for the client, which it then closes. */
const ROBLOX_LOADING = ".foundation-web-loading-spinner"

/** How long Roblox's dialog may take to appear after the launch. */
const DIALOG_WAIT = 2e3
/** Launching again swaps Roblox's dialog for a new one within this long. */
const REPLACED_WAIT = 500

/** A new match can take a few tries while Roblox starts a server for it. */
const MATCH_TRIES = 3
const MATCH_RETRY = 2e3
/** Roblox's join statuses for "not yet, ask again". */
const STATUS_WAITING = [0, 1]

const UPTIME_TICK = 1e3
const ICON_SIZE = "150x150"

const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-medium height-1000 padding-x-medium"

const stateLayer = () =>
	html`<div
		aria-hidden="true"
		class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
	></div>`

/** Everything known about the join so far. */
interface Joining {
	launch: Launch
	gameName: string | null
	icon: string | null
	status: string
	/** Roblox closed its dialog because the client answered. */
	clientStarted: boolean
	jobId: string | null
	details: ServerDetails | null
	owner: { id: number; name: string; displayName: string } | null
	followed: string | null
}

const regionText = (location: ServerLocation | undefined) =>
	!location
		? null
		: location.country.name === "United States"
			? `${location.city}, ${location.region.name}, United States`
			: `${location.city}, ${location.country.name}`

const row = (label: string, value: string | Node, className = "") => {
	const item = html`<div class="btr-joining-row ${className}">
		<dt class="text-body-small content-muted">${label}</dt>
		<dd class="text-body-small content-default"></dd>
	</div>`
	item.$req("dd").append(value)
	return item
}

const rowsOf = (state: Joining): HTMLElement[] => {
	const { launch, details } = state
	const info = details?.info
	const rows: HTMLElement[] = []
	const isPrivate = launch.kind === "private" || !!info?.privateServerOwnerId

	if (state.followed) {
		rows.push(row("Following", state.followed))
	}

	if (state.jobId) {
		// Hidden until pointed at, as someone could follow you in with it.
		rows.push(
			row(
				"Server ID",
				html`<span class="btr-joining-spoiler" title="Point at it to show it">${state.jobId}</span>`,
			),
		)
	}

	if (isPrivate) {
		const owner = state.owner
		rows.push(
			row(
				"Private server",
				owner
					? html`<a class="text-link" href="/users/${owner.id}/profile" target="_blank"
							>${owner.displayName} (@${owner.name})</a
						>`
					: "Yes",
			),
		)
	}

	const region = regionText(details?.location)
	if (region) {
		rows.push(row("Region", region))
	}

	if (info?.placeVersion) {
		rows.push(row("Version", String(info.placeVersion)))
	}

	if (info?.startedAt) {
		const uptime = html`<span class="btr-joining-uptime"></span>`
		uptime.dataset.startedAt = String(info.startedAt)
		uptime.textContent = formatUptime(Date.now() - info.startedAt, true)
		rows.push(row("Uptime", uptime))
	}

	if (info?.rccVersion) {
		rows.push(row("Server build", info.rccVersion))
	}

	if (info?.channel) {
		rows.push(row("Channel", info.channel))
	}

	const block = serverBlock(details?.status, details?.message)
	if (block && block !== "private") {
		rows.push(row("Note", SERVER_BLOCK_TEXT[block], "btr-joining-alert"))
	}

	return rows
}

const buildPanel = () =>
	html`<section class="btr-joining padding-x-xlarge padding-bottom-large">
		<div class="btr-joining-card radius-medium bg-shift-100 flex flex-col gap-small">
			<div class="flex items-center gap-medium">
				<img class="btr-joining-icon radius-medium" alt="" hidden />
				<div class="flex flex-col min-width-0">
					<span
						class="btr-joining-game text-title-medium content-emphasis text-truncate-end"
					></span>
					<span class="btr-joining-status text-body-small content-muted"></span>
				</div>
			</div>
			<dl class="btr-joining-rows flex flex-col gap-xsmall"></dl>
		</div>
	</section>`

const render = (panel: HTMLElement, state: Joining) => {
	const icon = panel.$req<HTMLImageElement>(".btr-joining-icon")
	icon.hidden = !state.icon
	if (state.icon && icon.src !== state.icon) {
		icon.src = state.icon
	}

	panel.$req(".btr-joining-game").textContent = state.gameName ?? "Roblox experience"
	panel.$req(".btr-joining-status").textContent = state.clientStarted ? "Roblox has started" : state.status
	panel.$req(".btr-joining-rows").replaceChildren(...rowsOf(state))
}

/** The game's name and icon, for the top of the panel. */
const gameOf = async (placeId: number) => {
	const [places, icons] = await Promise.all([
		getJson(`https://games.roblox.com/v1/games/multiget-place-details?placeIds=${placeId}`),
		getJson(
			`https://thumbnails.roblox.com/v1/places/gameicons?placeIds=${placeId}&size=${ICON_SIZE}&format=Webp&isCircular=false`,
		),
	])

	const name = places?.[0]?.name
	const icon = icons?.data?.[0]

	return {
		name: typeof name === "string" ? name : null,
		icon: icon?.state === "Completed" && typeof icon.imageUrl === "string" ? icon.imageUrl : null,
	}
}

const startingStatus = (launch: Launch) =>
	launch.kind === "private"
		? "Joining a private server"
		: launch.kind === "follow"
			? "Joining someone's server"
			: launch.kind === "server"
				? "Joining a server"
				: "Roblox picks a server for you"

/** Asks for a new match until Roblox has a server for it, a few times at most. */
const lookUpMatch = async (placeId: number, signal: AbortSignal) => {
	let details: ServerDetails | null = null

	for (let tries = 0; tries < MATCH_TRIES && !signal.aborted; tries++) {
		if (tries) {
			await delay(MATCH_RETRY)
		}

		details = await lookUpJoin({ kind: "game", placeId })

		if (details.info || !STATUS_WAITING.includes(details.status ?? -1)) {
			break
		}
	}

	return details
}

/**
 * Finds out what it can about the join and updates the panel as it goes.
 * Roblox's join service is only asked with Always Get Server Info on, and a
 * server the server list already looked up isn't asked about again.
 */
const gather = async (state: Joining, update: () => void, signal: AbortSignal) => {
	const { launch } = state
	const lookUp = !!SETTINGS.get("gamedetails.joiningAlwaysLookUp")
	let placeId = launch.kind === "follow" ? null : launch.placeId

	const showGame = (id: number) =>
		gameOf(id).then((game) => {
			state.gameName = game.name
			state.icon = game.icon
			update()
		})

	const games: Promise<void>[] = placeId ? [showGame(placeId)] : []

	if (launch.kind === "follow") {
		const [user] = await getUsers([launch.userId])
		state.followed = user ? `${user.displayName} (@${user.name})` : `User ${launch.userId}`
		update()
	}

	let details: ServerDetails | null = null

	if (launch.kind === "server") {
		state.jobId = launch.jobId
		details = getCachedServerDetails(launch.jobId)

		if (!details && lookUp) {
			state.status = "Looking up the server..."
			update()
			details = await new Promise((resolve) => getServerDetails(launch.placeId, launch.jobId, resolve))
		}
	} else if (lookUp) {
		state.status = "Looking up the server..."
		update()

		details =
			launch.kind === "private"
				? launch.accessCode || launch.linkCode
					? await lookUpJoin(launch)
					: null
				: launch.kind === "follow"
					? await lookUpJoin({ kind: "follow", userId: launch.userId })
					: await lookUpMatch(launch.placeId, signal)
	} else if (launch.kind === "follow") {
		// Where they are, as anyone may see it, costs no join request.
		const [presence] = await getPresences([launch.userId])

		if (presence?.gameId) {
			state.jobId = presence.gameId
			details = getCachedServerDetails(presence.gameId)
		}

		placeId = presence?.placeId ?? null
	}

	if (signal.aborted) {
		return
	}

	const info = details?.info
	state.details = details
	state.jobId = info?.jobId ?? state.jobId
	state.status =
		info && launch.kind === "game"
			? "Roblox matched you to this server"
			: info || details?.location || !details
				? startingStatus(launch)
				: "Couldn't look up the server"

	if (!placeId && info?.placeId) {
		placeId = info.placeId
	}

	if (placeId && !games.length) {
		games.push(showGame(placeId))
	}

	if (info?.privateServerOwnerId) {
		const [owner] = await getUsers([info.privateServerOwnerId])
		state.owner = owner ?? null
	}

	update()
	await Promise.all(games)
}

/**
 * A dialog of ours, built like Roblox's, that keeps the panel once Roblox's
 * own has closed. Background clicks close it if the setting says so.
 */
const openOwnDialog = (panel: HTMLElement, close: () => void, signal: AbortSignal) => {
	const overlay = html`<div
		class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop btr-joining-overlay"
		data-state="open"
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="btr-joining-title"
			class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-joining-dialog"
			data-size="Medium"
			tabindex="-1"
		>
			<div class="absolute foundation-web-dialog-close-container">
				<button
					type="button"
					class="foundation-web-close-affordance flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus bg-over-media-100 padding-small radius-circle btr-joining-close"
					aria-label="Close"
				>
					<span class="icon icon-regular-x size-[var(--icon-size-medium)]"></span>
				</button>
			</div>
			<div class="padding-x-xlarge padding-top-xlarge padding-bottom-large">
				<h2 id="btr-joining-title" class="text-heading-small margin-none">What you're joining</h2>
			</div>
			<div class="btr-joining-slot"></div>
			<div class="padding-x-xlarge padding-bottom-xlarge flex">
				<button
					type="button"
					class="${BUTTON} bg-action-standard content-action-standard grow btr-joining-done"
				>
					<span class="text-truncate-end text-no-wrap">Close</span>
				</button>
			</div>
		</div>
	</div>`

	for (const button of overlay.$findAll("button")) {
		button.prepend(stateLayer())
	}

	overlay.$req(".btr-joining-slot").replaceWith(panel)

	const onKey = (ev: KeyboardEvent) => {
		if (ev.key === "Escape") {
			ev.stopPropagation()
			close()
		}
	}

	overlay.$req(".btr-joining-close").$on("click", close)
	overlay.$req(".btr-joining-done").$on("click", close)
	overlay.$on("mousedown", (ev: MouseEvent) => {
		if (ev.target === overlay && SETTINGS.get("gamedetails.joiningCloseOnBackground")) {
			close()
		}
	})
	document.addEventListener("keydown", onKey, true)

	signal.addEventListener(
		"abort",
		() => {
			document.removeEventListener("keydown", onKey, true)
			overlay.remove()
		},
		{ once: true },
	)

	document.body.append(overlay)
	overlay.$req<HTMLElement>(".btr-joining-dialog").focus()
}

/**
 * Puts the panel in Roblox's dialog, under its "Roblox is loading" line, and
 * follows the dialog: closed by you, the panel goes with it; closed by Roblox
 * because the client answered, the panel moves to a dialog of ours.
 */
const followRobloxDialog = async (
	panel: HTMLElement,
	close: () => void,
	onClientStarted: () => void,
	signal: AbortSignal,
) => {
	let wait = DIALOG_WAIT

	while (!signal.aborted) {
		let dialog: Element

		try {
			dialog = await waitFor(ROBLOX_DIALOG, { timeout: wait, signal })
		} catch {
			// No dialog from Roblox, as on pages that launch without one, or no
			// new one after Roblox closed its own because the client started.
			if (!signal.aborted) {
				if (wait === REPLACED_WAIT) {
					onClientStarted()
				}

				openOwnDialog(panel, close, signal)
			}
			return
		}

		const overlay = dialog.parentElement!
		const heading = dialog.querySelector("h2")?.parentElement

		if (heading) {
			heading.after(panel)
		} else {
			dialog.append(panel)
		}

		let closedByYou = false
		let loading = !!dialog.querySelector(ROBLOX_LOADING)

		// Roblox's dialog closes on a click outside it; with the setting off,
		// such clicks are kept from it, so the info stays up to read.
		const onPointer = (ev: Event) => {
			if (ev.target !== overlay) {
				closedByYou ||= !!(ev.target as Element).closest?.(".foundation-web-close-affordance")
				return
			}

			if (SETTINGS.get("gamedetails.joiningCloseOnBackground")) {
				closedByYou = true
			} else {
				ev.stopPropagation()
				ev.preventDefault()
			}
		}

		const onKey = (ev: KeyboardEvent) => {
			closedByYou ||= ev.key === "Escape"
		}

		const gone = new Promise<void>((resolve) => {
			const observer = new MutationObserver(() => {
				if (!dialog.isConnected) {
					observer.disconnect()
					resolve()
				} else {
					loading = !!dialog.querySelector(ROBLOX_LOADING)
				}
			})

			observer.observe(document.body, { childList: true, subtree: true })
			signal.addEventListener("abort", () => observer.disconnect(), { once: true })
		})

		for (const type of ["pointerdown", "mousedown", "click"]) {
			window.addEventListener(type, onPointer, true)
		}
		window.addEventListener("keydown", onKey, true)

		await Promise.race([
			gone,
			new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true })),
		])

		for (const type of ["pointerdown", "mousedown", "click"]) {
			window.removeEventListener(type, onPointer, true)
		}
		window.removeEventListener("keydown", onKey, true)

		if (signal.aborted) {
			return
		}

		// Closed while still waiting for the client and not by you: Roblox saw the
		// client start, so the info stays in our dialog. A dialog that had moved on
		// to offering the download was closed by its own buttons.
		if (closedByYou || !loading) {
			close()
			return
		}

		wait = REPLACED_WAIT
	}
}

let current: AbortController | null = null

const showJoining = (launch: Launch) => {
	current?.abort()
	const controller = (current = new AbortController())
	const { signal } = controller

	const state: Joining = {
		launch,
		gameName: null,
		icon: null,
		status: startingStatus(launch),
		jobId: null,
		details: null,
		owner: null,
		followed: null,
		clientStarted: false,
	}

	const panel = buildPanel()
	const update = () => {
		if (!signal.aborted) {
			render(panel, state)
		}
	}

	const close = () => {
		controller.abort()
		panel.remove()
	}

	const ticker = setInterval(() => {
		const uptime = panel.querySelector<HTMLElement>(".btr-joining-uptime")
		const startedAt = Number(uptime?.dataset.startedAt)

		if (uptime && startedAt) {
			uptime.textContent = formatUptime(Date.now() - startedAt, true)
		}
	}, UPTIME_TICK)

	signal.addEventListener("abort", () => clearInterval(ticker), { once: true })

	update()
	const onClientStarted = () => {
		state.clientStarted = true
		update()
	}

	void followRobloxDialog(panel, close, onClientStarted, signal)
	void gather(state, update, signal).catch((err: unknown) => {
		console.warn("[btr] What Am I Joining", err)
	})
}

/** Watches for game launches on every page, for as long as the page is open. */
export const initWhatAmIJoining = () => {
	watch("iframe#gamelaunch", (frame) => {
		const launch = parseLaunch(frame.getAttribute("src") ?? "")

		if (launch) {
			showJoining(launch)
		}
	})
}
