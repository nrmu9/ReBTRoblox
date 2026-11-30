import { defineFeature } from "@/runtime/define"
import { isRecord, listOf, str } from "@/api/check"
import { isId } from "@/platform/pageInput"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { btrLocalStorage } from "@/platform/localStorage"
import { formatNumber, getJson } from "@/util"
import { allPages, cursorParam } from "@/api/helpers"
import { sumVisits } from "@/features/social/parse"

// A community's creation never changes; visits are kept for an hour.
const CREATED_KEPT_FOR = 30 * 24 * 60 * 60e3
const VISITS_KEPT_FOR = 60 * 60e3
// Roblox's filter for the experiences anyone can see.
const PUBLIC_ONLY = 2
// 5,000 experiences, far past any real community, so a runaway list stops.
const MAX_PAGES = 100

const createdAt = async (groupId: number): Promise<number | null> => {
	const key = `groupCreated-${groupId}`
	const cached = btrLocalStorage.getItem<number>(key)

	if (cached) {
		return cached
	}

	const json = await getJson(`https://groups.roblox.com/v2/groups?groupIds=${groupId}`)
	const created = Date.parse(
		str(
			listOf(json, "data", (group) =>
				isRecord(group) && group["id"] === groupId ? group : null,
			)?.[0]?.["created"],
		) ?? "",
	)

	if (!Number.isFinite(created)) {
		return null
	}

	btrLocalStorage.setItem(key, created, { expires: Date.now() + CREATED_KEPT_FOR })
	return created
}

const totalVisits = async (groupId: number): Promise<number | null> => {
	const key = `groupVisits-${groupId}`
	const cached = btrLocalStorage.getItem<number>(key)

	if (cached !== null) {
		return cached
	}

	const games = await allPages(
		(cursor) =>
			`https://games.roblox.com/v2/groups/${groupId}/gamesV2?accessFilter=${PUBLIC_ONLY}&limit=50&sortOrder=Desc${cursorParam(cursor)}`,
		{ maxPages: MAX_PAGES },
	)

	if (!games) {
		return null
	}

	const total = sumVisits(games)
	btrLocalStorage.setItem(key, total, { expires: Date.now() + VISITS_KEPT_FOR })
	return total
}

const PILL =
	"flex items-center bg-surface-300 radius-circle text-caption-medium padding-x-medium padding-y-xsmall profile-insight-pill-button btr-group-visits"

export const showCommunityStats = (groupId: number, signal: AbortSignal): void => {
	const created = createdAt(groupId)
	const visits = totalVisits(groupId)

	watch(
		".group-profile-header .profile-header-details-owner-name, .profile-header-details-owner-name",
		async (owner) => {
			const at = await created

			if (!at || signal.aborted || owner.parentElement?.querySelector(".btr-group-created")) {
				return
			}

			const date = new Date(at)
			owner.after(
				html`<span
					class="btr-group-created text-body-medium content-muted"
					title="${date.toLocaleString()}"
					>Created
					${date.toLocaleDateString(undefined, {
						year: "numeric",
						month: "short",
						day: "numeric",
					})}</span
				>`,
			)
		},
		{ signal },
	)

	watch(
		".profile-insights-container",
		async (insights) => {
			const total = await visits

			if (total === null || signal.aborted || insights.querySelector(".btr-group-visits")) {
				return
			}

			const pill = html`<span class="${PILL}" title="Visits to the community's public experiences"
				>${formatNumber(total)} ${total === 1 ? "visit" : "visits"}</span
			>`

			// After Roblox's member count, before the More pill.
			if (insights.firstElementChild) {
				insights.firstElementChild.after(pill)
			} else {
				insights.append(pill)
			}
		},
		{ signal },
	)
}

/** Roblox's own header, so it doesn't depend on the master switch. */
export const communityStatsFeature = defineFeature({
	id: "communityStats",
	settings: "groups.communityStats",
	pages: "groups",
	live: false,
	run({ params, signal }) {
		const groupId = Number(params[0])

		if (isId(groupId)) {
			showCommunityStats(groupId, signal)
		}
	},
})
