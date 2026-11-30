import { defineFeature } from "@/runtime/define"
import { injectScript } from "@/platform/messaging"
import { isId, isKey } from "@/platform/pageInput"
import { getServerDetails } from "@/features/servers/serverDetails"
import { wantsServerLookups } from "@/features/servers/format"

/** Roblox's server list, paged by the page world. */
export const pagedServersFeature = defineFeature({
	id: "pagedServers",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	page: { name: "pagedServers" },
})

let answering = false

/** The page world asks where servers are for Server Info's regions and the server cards. */
export const serverRegionsFeature = defineFeature({
	id: "serverRegions",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	// The listener can't be taken off again.
	live: false,
	run({ settings }) {
		const wanted = wantsServerLookups({
			showServerRegion: settings.get("gamedetails.showServerRegion"),
			serverList: settings.get("gamedetails.serverList"),
			serverUptime: settings.get("gamedetails.serverUptime"),
			serverVersion: settings.get("gamedetails.serverVersion"),
			miscIndicators: settings.get("gamedetails.miscIndicators"),
			serverAddress: settings.get("gamedetails.serverAddress"),
		})

		if (!wanted || answering) {
			return
		}

		answering = true
		const requesting = new Set<string>()

		injectScript.listen("getServerRegion", (placeId, jobId) => {
			if (!isId(placeId) || !isKey(jobId, 64) || requesting.has(jobId)) {
				return
			}
			requesting.add(jobId)

			getServerDetails(placeId, jobId, (details) => {
				requesting.delete(jobId)
				injectScript.send("setServerRegion", jobId, details)
			})
		})
	},
})
