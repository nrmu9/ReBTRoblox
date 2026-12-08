import { defineFeature } from "@/runtime/define"
import { button as foundationButton, setButtonLabel } from "@/ui/button"
import { injectScript } from "@/platform/messaging"
import { GAME, routePlaceId } from "@/features/game/dom"
import { getCachedServerLocation, getServerDetails, regionLabel } from "@/features/servers/serverDetails"
import { on } from "@/dom/events"
import { api } from "@/api"
import { isRecord } from "@/api/check"
import type { ServerLocation } from "@/platform/messages"

const REGION_LOOKUPS = 10
// The emptiest servers come first, so one page is plenty.
const SERVERS_READ = 25
const RESET_AFTER = 3000

interface PublicServer {
	id: string
	playing: number
	maxPlayers: number
	ping?: number
}

const readServer = (json: unknown): PublicServer | null => {
	if (!isRecord(json)) {
		return null
	}

	const { id, playing, maxPlayers, ping } = json

	return typeof id === "string" && typeof playing === "number" && typeof maxPlayers === "number"
		? { id, playing, maxPlayers, ...(typeof ping === "number" ? { ping } : {}) }
		: null
}

const lookUpLocation = (placeId: number, jobId: string): Promise<ServerLocation | null> =>
	new Promise((resolve) => getServerDetails(placeId, jobId, (details) => resolve(details.location ?? null)))

const smallestServer = async (placeId: number, button: HTMLButtonElement) => {
	const page = await api.games.servers(
		{ placeId, sortOrder: "Asc", excludeFullGames: true, limit: SERVERS_READ },
		{ retries: 0 },
	)

	const candidates = page.items
		.flatMap((item) => readServer(item) ?? [])
		.filter((server) => server.playing < server.maxPlayers)
		.toSorted((a, b) => a.playing - b.playing || (a.ping ?? 999) - (b.ping ?? 999))

	// Known regions are free. The rest take a lookup each, so only a few are checked.
	const region = document.querySelector<HTMLSelectElement>(
		`${GAME.publicServers} .btr-region-filter select`,
	)?.value

	if (!region) {
		return { server: candidates[0], region }
	}

	let lookups = 0

	for (const server of candidates) {
		let location = getCachedServerLocation(server.id)

		if (!location) {
			if (lookups >= REGION_LOOKUPS) {
				continue
			}

			lookups++
			setButtonLabel(button, `Checking ${lookups}/${REGION_LOOKUPS}…`)
			location = await lookUpLocation(placeId, server.id)
		}

		if (regionLabel(location) === region) {
			return { server, region }
		}
	}

	return { server: null, region }
}

const joinButton = (placeId: number) => {
	const button = foundationButton({ label: "Join Smallest", size: "small", className: "btr-join-smallest" })
	button.title = "Joins the public server with the fewest players"

	const reset = (text: string) => {
		setButtonLabel(button, text)
		setTimeout(() => {
			button.disabled = false
			setButtonLabel(button, "Join Smallest")
		}, RESET_AFTER)
	}

	on(button, "click", async () => {
		button.disabled = true
		setButtonLabel(button, "Finding…")

		try {
			const { server, region } = await smallestServer(placeId, button)

			if (server) {
				injectScript.call("gamedetailsJoinServer", placeId, server.id)
				reset("Joining…")
			} else {
				reset(region ? "None in region" : "No servers")
			}
		} catch {
			reset("Try again")
		}
	})

	return button
}

export const joinSmallestFeature = defineFeature({
	id: "joinSmallest",
	settings: "gamedetails.serverTools",
	pages: "gamedetails",
	live: false,
	run(ctx) {
		const placeId = routePlaceId(ctx)

		ctx.watch(`${GAME.publicServers} .server-list-container-header`, (header) => {
			if (header.querySelector(".btr-join-smallest")) {
				return
			}

			const button = joinButton(placeId)
			const refresh = header.querySelector(".rbx-refresh")

			if (refresh) {
				refresh.before(button)
			} else {
				header.append(button)
			}
		})
	},
})
