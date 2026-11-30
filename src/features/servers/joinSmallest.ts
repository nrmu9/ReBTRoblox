import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { GAME, routePlaceId } from "@/features/game/dom"
import { getCachedServerLocation, getServerDetails, regionLabel } from "@/features/servers/serverDetails"
import { on } from "@/dom/events"

const REGION_LOOKUPS = 10
const RESET_AFTER = 3000

const lookUpLocation = (placeId: number, jobId: string): Promise<any> =>
	new Promise((resolve) => getServerDetails(placeId, jobId, (details) => resolve(details.location ?? null)))

const smallestServer = async (placeId: number, button: HTMLButtonElement) => {
	const res = await fetch(
		`https://games.roblox.com/v1/games/${placeId}/servers/Public?sortOrder=Asc&excludeFullGames=true&limit=25`,
		{ credentials: "include" },
	)
	const json = await res.json()

	const candidates = ((json?.data ?? []) as any[])
		.filter((server) => server.playing < server.maxPlayers)
		.toSorted((a, b) => a.playing - b.playing || (a.ping ?? 999) - (b.ping ?? 999))

	// Known regions are free; the rest take a lookup each, so only a few.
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
			button.textContent = `Checking ${lookups}/${REGION_LOOKUPS}...`
			location = await lookUpLocation(placeId, server.id)
		}

		if (regionLabel(location) === region) {
			return { server, region }
		}
	}

	return { server: null, region }
}

const joinButton = (placeId: number) => {
	const button = html<HTMLButtonElement>`<button
		type="button"
		class="btn-control-xs btn-min-width btr-join-smallest"
		title="Joins the public server with the fewest players"
	>
		Join Smallest
	</button>`

	const reset = (text: string) => {
		button.textContent = text
		setTimeout(() => {
			button.disabled = false
			button.textContent = "Join Smallest"
		}, RESET_AFTER)
	}

	on(button, "click", async () => {
		button.disabled = true
		button.textContent = "Finding..."

		try {
			const { server, region } = await smallestServer(placeId, button)

			if (server) {
				injectScript.call("gamedetailsJoinServer", placeId, server.id)
				reset("Joining...")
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
				refresh.after(button)
			} else {
				header.append(button)
			}
		})
	},
})
