import { defineFeature } from "@/runtime/define"
import { field, isId, listOf } from "@/api/check"
import { routePlaceId } from "@/features/game/dom"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { chunks } from "@/api/helpers"
import { api, orNull } from "@/api"

/** How many places Roblox gives the version of in one request. */
const VERSIONS_BATCH = 50

export const getPlaceVersions = async (placeIds: readonly number[]): Promise<Map<number, number>> => {
	const versions = new Map<number, number>()

	for (const batch of chunks([...new Set(placeIds)], VERSIONS_BATCH)) {
		const answer = await orNull(api.assets.latestVersions({ assetIds: batch }))

		for (const result of listOf(answer, "results", (entry) => entry) ?? []) {
			const version = field(result, "versionNumber")
			const assetId = field(result, "assetId")

			if (field(result, "status") === "Success" && Number.isSafeInteger(version) && isId(assetId)) {
				versions.set(assetId, version as number)
			}
		}
	}

	return versions
}

export const addPlaceVersion = async (placeId: number, signal: AbortSignal) => {
	const version = (await getPlaceVersions([placeId])).get(placeId)

	if (!version || signal.aborted) {
		return
	}

	const stat = html`<li class="game-stat btr-place-version">
		<p class="text-label text-overflow font-caption-header">Version</p>
		<p class="text-lead font-caption-body">${version}</p>
	</li>`

	stat.title = "The version of this place that new servers start on"

	watch(
		".game-stat-container",
		(list) => {
			if (!list.querySelector(".btr-place-version")) {
				list.append(stat)
			}
		},
		{ signal },
	)
}

export const placeVersionFeature = defineFeature({
	id: "placeVersion",
	settings: ["gamedetails.enabled", "gamedetails.placeVersion"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const placeId = routePlaceId(ctx)

		if (isId(placeId)) {
			await addPlaceVersion(placeId, ctx.signal)
		}
	},
})
