import { type PlaceId, toPlaceId, toUserId } from "@/api/ids"
import { places, presence as presenceCache, thumbnails, users } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { observe, waitFor } from "@/dom/watch"
import { html } from "@/dom/html"
import { heldSpace, keepSpace } from "@/dom/holdSpace"
import type { ServerDetails, ServerLocation } from "@/platform/messages"
import { delay, must } from "@/util"
import { getCachedServerDetails, getServerDetails, lookUpJoin } from "@/features/servers/serverDetails"
import {
	countryName,
	formatUptime,
	isUnitedStates,
	joinInfoOf,
	locationOf,
	parseLaunch,
	SERVER_BLOCK_TEXT,
	serverBlock,
	type Launch,
} from "@/features/servers/format"
import { SETTINGS } from "@/platform/settings"
import { button } from "@/ui/button"
import { dialogFrame } from "@/ui/dialog"
import { on } from "@/dom/events"
import { closestTo, req } from "@/dom/query"
import { SECOND } from "@/util/time"

// Roblox launches the client via a hidden iframe#gamelaunch whose src names the join.

const ROBLOX_DIALOG = ".foundation-web-dialog-overlay > .download-dialog"
/** Roblox's dialog shows a spinner while it waits for the client, which it then closes. */
const ROBLOX_LOADING = ".foundation-web-loading-spinner"

const DIALOG_WAIT = 2 * SECOND
/** Launching again swaps Roblox's dialog for a new one within this long. */
const REPLACED_WAIT = 500

/** A new match can take a few tries while Roblox starts a server for it. */
const MATCH_TRIES = 3
const MATCH_RETRY = 2 * SECOND
/** Roblox's join statuses for "not yet, ask again". */
const STATUS_WAITING = [0, 1]

const UPTIME_TICK = 30 * SECOND
const ICON_SIZE = "150x150"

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
		: isUnitedStates(location)
			? `${location.city}, ${location.region?.name}, United States`
			: `${location.city}, ${countryName(location)}`

const row = (label: string, value: string | Node, className = "") => {
	const item = html`<div class="btr-joining-row ${className}">
		<dt class="text-body-small content-muted">${label}</dt>
		<dd class="text-body-small content-default"></dd>
	</div>`
	req(item, "dd").append(value)
	return item
}

const rowsOf = (state: Joining): HTMLElement[] => {
	const { launch, details } = state
	const info = joinInfoOf(details)
	const rows: HTMLElement[] = []
	const isPrivate = launch.kind === "private" || !!info?.privateServerOwnerId

	if (state.followed) {
		rows.push(row("Following", state.followed))
	}

	if (state.jobId) {
		// Hidden until pointed at, since someone could follow you in with it.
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

	const region = regionText(locationOf(details))
	if (region) {
		rows.push(row("Region", region))
	}

	if (info?.placeVersion) {
		rows.push(row("Version", String(info.placeVersion)))
	}

	if (info?.startedAt) {
		const uptime = html`<span class="btr-joining-uptime"></span>`
		uptime.dataset["startedAt"] = String(info.startedAt)
		uptime.textContent = formatUptime(Date.now() - info.startedAt)
		rows.push(row("Uptime", uptime))
	}

	if (info?.rccVersion) {
		rows.push(row("Server build", info.rccVersion))
	}

	if (info?.channel) {
		rows.push(row("Channel", info.channel))
	}

	const block = details?.kind === "refused" ? serverBlock(details.status, details.message) : null
	if (block && block !== "private") {
		rows.push(row("Note", SERVER_BLOCK_TEXT[block], "btr-joining-alert"))
	}

	return rows
}

const buildPanel = () =>
	html`<section class="btr-joining padding-x-xlarge padding-bottom-large">
		<div class="btr-joining-card radius-medium bg-shift-100 flex flex-col gap-small">
			<div class="flex items-center gap-medium">
				<span class="btr-joining-icon radius-medium bg-shift-200"><img alt="" hidden /></span>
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
	const icon = req(panel, ".btr-joining-icon > img")
	icon.hidden = !state.icon
	if (state.icon && icon.src !== state.icon) {
		icon.src = state.icon
	}

	req(panel, ".btr-joining-game").textContent = state.gameName ?? "Roblox experience"
	req(panel, ".btr-joining-status").textContent = state.clientStarted ? "Roblox has started" : state.status
	req(panel, ".btr-joining-rows").replaceChildren(...rowsOf(state))
}

const gameOf = async (placeId: PlaceId) => {
	const [place, icon] = await Promise.all([
		places.get(placeId),
		thumbnails.get({ type: "PlaceIcon", id: placeId, size: ICON_SIZE, format: "Webp" }),
	])

	return { name: place?.name || null, icon }
}

const startingStatus = (launch: Launch) =>
	launch.kind === "private"
		? "Joining a private server"
		: launch.kind === "follow"
			? "Joining someone's server"
			: launch.kind === "server"
				? "Joining a server"
				: "Roblox picks a server for you"

const lookUpMatch = async (placeId: PlaceId, signal: AbortSignal) => {
	let details: ServerDetails | null = null

	for (let tries = 0; tries < MATCH_TRIES && !signal.aborted; tries++) {
		if (tries) {
			await delay(MATCH_RETRY)
		}

		details = await lookUpJoin({ kind: "game", placeId })

		if (details.kind !== "refused" || !STATUS_WAITING.includes(details.status ?? -1)) {
			break
		}
	}

	return details
}

const gather = async (state: Joining, update: () => void, signal: AbortSignal) => {
	const { launch } = state
	const lookUp = !!SETTINGS.get("gamedetails.joiningAlwaysLookUp")
	let placeId = launch.kind === "follow" ? null : launch.placeId

	const showGame = (id: number) =>
		gameOf(toPlaceId(id)).then((game) => {
			state.gameName = game.name
			state.icon = game.icon
			update()
		})

	const games: Promise<void>[] = placeId ? [showGame(placeId)] : []

	// format.ts is shared with inject.js, so its ids stay plain numbers until here.
	if (launch.kind === "follow") {
		const user = await users.get(toUserId(launch.userId))
		state.followed = user ? `${user.displayName} (@${user.name})` : `User ${launch.userId}`
		update()
	}

	let details: ServerDetails | null = null

	if (launch.kind === "server") {
		state.jobId = launch.jobId
		details = getCachedServerDetails(launch.jobId)

		if (!details && lookUp) {
			state.status = "Looking up the server…"
			update()
			details = await new Promise((resolve) => getServerDetails(launch.placeId, launch.jobId, resolve))
		}
	} else if (lookUp) {
		state.status = "Looking up the server…"
		update()

		details =
			launch.kind === "private"
				? launch.accessCode || launch.linkCode
					? await lookUpJoin(launch)
					: null
				: launch.kind === "follow"
					? await lookUpJoin({ kind: "follow", userId: toUserId(launch.userId) })
					: await lookUpMatch(toPlaceId(launch.placeId), signal)
	} else if (launch.kind === "follow") {
		// Their public location costs no join request.
		const presence = await presenceCache.get(toUserId(launch.userId), { fresh: true })

		if (presence?.gameId) {
			state.jobId = presence.gameId
			details = getCachedServerDetails(presence.gameId)
		}

		placeId = presence?.placeId ?? null
	}

	if (signal.aborted) {
		return
	}

	const info = joinInfoOf(details)
	state.details = details
	state.jobId = info?.jobId ?? state.jobId
	state.status =
		info && launch.kind === "game"
			? "Roblox will most likely put you in this server"
			: info || details?.kind === "located" || !details
				? startingStatus(launch)
				: "Couldn't look up the server"

	if (!placeId && info?.placeId) {
		placeId = info.placeId
	}

	if (placeId && !games.length) {
		games.push(showGame(placeId))
	}

	if (info?.privateServerOwnerId) {
		const owner = await users.get(toUserId(info.privateServerOwnerId))
		state.owner = owner ?? null
	}

	update()
	await Promise.all(games)
}

/** Keeps the panel up once Roblox's own dialog has closed. */
const openOwnDialog = (panel: HTMLElement, close: () => void, signal: AbortSignal) => {
	const title = html`<h2 class="text-heading-small margin-none">What you're joining</h2>`
	const head = html`<div class="padding-x-xlarge padding-top-xlarge padding-bottom-large"></div>`
	head.append(title)

	const done = button({ label: "Close", className: "btr-joining-done" })
	done.classList.add("grow")
	const foot = html`<div class="padding-x-xlarge padding-bottom-xlarge flex"></div>`
	foot.append(done)

	const shown = dialogFrame([head, panel, foot], {
		title,
		size: "medium",
		className: "btr-joining-dialog",
		overlayClass: "btr-joining-overlay",
		backdrop: () => SETTINGS.get("gamedetails.joiningCloseOnBackground"),
		signal,
		onClose: close,
	})

	on(done, "click", () => void shown.close())
}

/** Closed by the user, the panel goes with it. Closed by Roblox, it moves to our dialog. */
const followRobloxDialog = async (
	panel: HTMLElement,
	close: () => void,
	onClientStarted: () => void,
	signal: AbortSignal,
) => {
	let wait = DIALOG_WAIT

	while (!signal.aborted) {
		const dialog = await waitFor(ROBLOX_DIALOG, { timeout: wait, signal })

		if (!dialog) {
			// No dialog. Some pages launch without one, or Roblox closed its own as the client started.
			if (!signal.aborted) {
				if (wait === REPLACED_WAIT) {
					onClientStarted()
				}

				openOwnDialog(panel, close, signal)
			}
			return
		}

		const overlay = must(dialog.parentElement, "overlay")
		const heading = dialog.querySelector("h2")?.parentElement

		if (heading) {
			heading.after(panel)
		} else {
			dialog.append(panel)
		}

		let closedByYou = false
		let loading = !!dialog.querySelector(ROBLOX_LOADING)

		// Roblox's dialog closes on outside clicks. With the setting off they are kept from it.
		const onPointer = (ev: Event) => {
			if (ev.target !== overlay) {
				closedByYou ||= !!closestTo(ev.target, ".foundation-web-close-affordance")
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
			const update = () => {
				if (!dialog.isConnected) {
					stop()
					resolve()
				} else {
					loading = !!dialog.querySelector(ROBLOX_LOADING)
				}
			}

			const stop = observe(document.body, { childList: true, subtree: true }, update, { signal })
		})

		const listening = new AbortController()
		const options = { capture: true, signal: listening.signal }

		for (const type of ["pointerdown", "mousedown", "click"]) {
			window.addEventListener(type, onPointer, options)
		}
		window.addEventListener("keydown", onKey, options)

		await Promise.race([
			gone,
			new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true })),
		])

		listening.abort()

		if (signal.aborted) {
			return
		}

		// Closed by Roblox while loading means the client started. Otherwise the user closed it.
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
		const startedAt = Number(uptime?.dataset["startedAt"])

		if (uptime && startedAt) {
			uptime.textContent = formatUptime(Date.now() - startedAt)
		}
	}, UPTIME_TICK)

	signal.addEventListener("abort", () => clearInterval(ticker), { once: true })

	update()

	// Held while details arrive one by one.
	const rows = req(panel, ".btr-joining-rows")
	const heldAs = `joining-${launch.kind}${SETTINGS.get("gamedetails.joiningAlwaysLookUp") ? "-lookup" : ""}`
	const held = heldSpace(heldAs)

	if (held) {
		rows.classList.add("btr-joining-held")
		rows.style.minHeight = `${held}px`
	}

	const release = () => {
		rows.classList.remove("btr-joining-held")
		rows.style.removeProperty("min-height")

		if (!signal.aborted) {
			keepSpace(heldAs, rows.offsetHeight)
		}
	}

	const onClientStarted = () => {
		state.clientStarted = true
		update()
	}

	void followRobloxDialog(panel, close, onClientStarted, signal)
	void gather(state, update, signal)
		.catch((err: unknown) => {
			console.warn("[btr] What Am I Joining", err)
		})
		.finally(release)
}

/** A dialog saying which server a join is going to, from the launch frame Roblox opens. */
export const whatAmIJoiningFeature = defineFeature({
	id: "whatAmIJoining",
	settings: "gamedetails.whatAmIJoining",
	pages: "www",
	run({ watch, observe }) {
		watch("iframe#gamelaunch", (frame) => {
			const show = () => {
				const launch = parseLaunch(frame.getAttribute("src") ?? "")

				if (launch) {
					showJoining(launch)
				}
			}

			show()
			// Roblox may reuse the frame and only change its src.
			observe(frame, { attributes: true, attributeFilter: ["src"] }, show)
		})
	},
})
