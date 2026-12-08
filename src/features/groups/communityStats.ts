import { defineFeature } from "@/runtime/define"
import { api, pages } from "@/api"
import { groups as groupCache } from "@/api/cache"
import { isId } from "@/api/check"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { btrLocalStorage } from "@/platform/localStorage"
import { formatNumber } from "@/util"
import { sumVisits } from "@/features/social/parse"
import { DAY, HOUR } from "@/util/time"
import { AccessFilter } from "@/api/enums"
import { type GroupId, toGroupId } from "@/api/ids"

// A community's creation date never changes. Visits are kept for an hour.
const CREATED_KEPT_FOR = 30 * DAY
const VISITS_KEPT_FOR = HOUR
// Stops a runaway list at 5,000 experiences, far past any real community.
const MAX_PAGES = 50

const createdAt = async (groupId: GroupId): Promise<number | null> => {
	const key = `groupCreated-${groupId}` as const
	const cached = btrLocalStorage.getItem(key)

	if (cached) {
		return cached
	}

	const created = Date.parse((await groupCache.get(groupId))?.created ?? "")

	if (!Number.isFinite(created)) {
		return null
	}

	btrLocalStorage.setItem(key, created, { expires: Date.now() + CREATED_KEPT_FOR })
	return created
}

const totalVisits = async (groupId: GroupId): Promise<number | null> => {
	const key = `groupVisits-${groupId}` as const
	const cached = btrLocalStorage.getItem(key)

	if (cached !== null) {
		return cached
	}

	const games = await pages(
		api.games.ofGroup,
		{ groupId, accessFilter: AccessFilter.Public, limit: 100 },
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

export const showCommunityStats = (groupId: GroupId, signal: AbortSignal): void => {
	const created = createdAt(groupId)
	const visits = totalVisits(groupId)

	watch(
		".group-profile-header .profile-header-details-owner-name, .profile-header-details-owner-name",
		async (owner) => {
			if (owner.parentElement?.querySelector(".btr-group-created")) {
				return
			}

			// Added before the date loads so its line doesn't push the header down later.
			const line = html`<span class="btr-group-created text-body-medium content-muted"> </span>`
			owner.after(line)
			const at = await created

			if (!at || signal.aborted) {
				line.remove()
				return
			}

			const date = new Date(at)
			line.title = date.toLocaleString()
			line.textContent = `Created ${date.toLocaleDateString(undefined, {
				year: "numeric",
				month: "short",
				day: "numeric",
			})}`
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

/** Works on Roblox's own header, so it doesn't need the master switch. */
export const communityStatsFeature = defineFeature({
	id: "communityStats",
	settings: "groups.communityStats",
	pages: "groups",
	live: false,
	run({ params, signal }) {
		const groupId = toGroupId(Number(params[0]))

		if (isId(groupId)) {
			showCommunityStats(groupId, signal)
		}
	},
})
