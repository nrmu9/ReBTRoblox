import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { chunks } from "@/rbx/requests"
import { RobloxApi } from "@/rbx/RobloxApi"

// Experience Version: the number of the place's latest published version,
// with the game's other stats, so developers can tell which update is live.

/** How many places Roblox gives the version of in one request. */
const VERSIONS_BATCH = 50

/** The published version of each place, by place id. Places Roblox won't say are left out. */
export const getPlaceVersions = async (placeIds: readonly number[]): Promise<Map<number, number>> => {
	const versions = new Map<number, number>()

	for (const batch of chunks([...new Set(placeIds)], VERSIONS_BATCH)) {
		const answer = await RobloxApi.develop.getLatestVersions(batch)

		for (const result of answer?.results ?? []) {
			if (result?.status === "Success" && Number.isSafeInteger(result.versionNumber)) {
				versions.set(result.assetId, result.versionNumber)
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
