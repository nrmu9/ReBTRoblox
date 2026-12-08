import type { UniverseId } from "@/api/ids"
import { html } from "@/dom/html"
import { req } from "@/dom/query"
import { api, orNull } from "@/api"
import { badges } from "@/api/endpoints/badges"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { formatNumber, formatUrlName } from "@/util"
import { dateFormat } from "@/util/date"
import { parseBadges, type GameBadge } from "@/features/game/badgeSorts"
import { badgeRarity } from "@/features/privateGames/status"

const MAX_PAGES = 20

const REUSE_WAIT = 1500

const badgeLists = new Map<number, Promise<GameBadge[] | null>>()

const readBadgePage = badges.ofUniverse.parse

const fetchBadges = async (universeId: UniverseId, reuse: boolean): Promise<GameBadge[] | null> => {
	const base = `https://badges.roblox.com/v1/universes/${universeId}/badges?`
	let robloxUrl = ""
	const reused = reuse
		? await waitForRobloxResponse((url, json) => {
				const match = url.startsWith(base) && !url.includes("cursor=") && readBadgePage(json) !== null
				robloxUrl = match ? url : robloxUrl
				return match
			}, REUSE_WAIT)
		: null

	// Later pages use the language of Roblox's first page.
	const languageCode = new URL(robloxUrl || base).searchParams.get("languageCode")
	const params = { universeId, limit: 100, sortOrder: "Asc", languageCode } as const
	const first = reused ? readBadgePage(reused) : await orNull(api.badges.ofUniverse(params))

	if (!first) {
		return null
	}

	const all = [...first.items]
	let cursor = first.next

	for (let page = 1; cursor && page < MAX_PAGES; page++) {
		const next = await orNull(api.badges.ofUniverse({ ...params, cursor }))

		if (!next) {
			return null
		}

		all.push(...next.items)
		cursor = next.next
	}

	return parseBadges(all)
}

/** Null when a page failed. `reuse` waits for Roblox's own first page. */
export const getBadges = (universeId: UniverseId, reuse = true): Promise<GameBadge[] | null> => {
	let found = badgeLists.get(universeId)

	if (!found) {
		found = fetchBadges(universeId, reuse)
		badgeLists.set(universeId, found)
		void found.then((badges) => badges ?? badgeLists.delete(universeId))
	}

	return found
}

// Roblox's own row markup, so the page's badge tweaks apply to it.
export const badgeRow = (
	badge: GameBadge,
	icon: string | undefined,
	dateOf: "created" | "updated" | null = null,
) => {
	const row = html`<li class="stack-row badge-row">
		<div class="badge-image">
			<a href="https://www.roblox.com/badges/${badge.id}/${formatUrlName(badge.name)}"
				><span class="thumbnail-2d-container badge-image-container"></span
			></a>
		</div>
		<div class="badge-content">
			<div class="badge-data-container">
				<div class="font-header-2 badge-name">${badge.name}</div>
				<p class="para-overflow">${badge.description}</p>
			</div>
			<ul class="badge-stats-container">
				<li>
					<div class="text-label">Rarity</div>
					<div class="font-header-2 badge-stats-info">${badgeRarity(badge.winRate * 100)}</div>
				</li>
				<li>
					<div class="text-label">Won Yesterday</div>
					<div class="font-header-2 badge-stats-info">${formatNumber(badge.wonYesterday)}</div>
				</li>
				<li>
					<div class="text-label">Won Ever</div>
					<div class="font-header-2 badge-stats-info">${formatNumber(badge.wonEver)}</div>
				</li>
			</ul>
		</div>
	</li>`

	if (icon) {
		req(row, ".badge-image-container").append(html`<img src="${icon}" alt="" />`)
	}

	const date = dateOf && badge[dateOf]
	if (date) {
		req(row, ".badge-name").after(
			html`<div class="btr-badge-date text-label">
				${dateOf === "created" ? "Created" : "Updated"} ${dateFormat(new Date(date), "MMM D, YYYY")}
			</div>`,
		)
	}

	return row
}
