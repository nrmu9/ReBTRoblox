import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { field, isId, listOf } from "@/api/check"
import { api, orNull } from "@/api"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import {
	COMMUNITY_SORTS,
	matchesFilter,
	sortCommunities,
	type Community,
	type CommunitySort,
} from "@/features/social/parse"
import { on } from "@/dom/events"
import { findAll, req } from "@/dom/query"

export interface CommunityCard extends Community {
	element: HTMLElement
}

const controls = () => {
	const element = html`<div class="btr-community-tools flex items-center gap-small">
		<input
			type="search"
			class="form-control input-field btr-community-filter"
			placeholder="Filter"
			aria-label="Filter communities"
			autocomplete="off"
		/>
		<select class="input-field btr-community-sort" aria-label="Sort communities"></select>
	</div>`

	const select = req<HTMLSelectElement>(element, "select")

	for (const [value, label] of Object.entries(COMMUNITY_SORTS)) {
		select.append(html`<option value="${value}">${label}</option>`)
	}

	return {
		element,
		filter: req<HTMLInputElement>(element, "input"),
		sort: select,
	}
}

/** Reorders the cards in place and hides the ones the filter leaves out; `shown` then lays them out. */
export const addCommunityControls = (
	header: Element,
	cards: () => readonly CommunityCard[],
	shown: (visible: HTMLElement[]) => void,
): void => {
	if (header.querySelector(".btr-community-tools")) {
		return
	}

	const { element, filter, sort } = controls()

	const apply = () => {
		const ordered = sortCommunities(cards(), sort.value as CommunitySort)
		const visible: HTMLElement[] = []

		for (const card of ordered) {
			const show = matchesFilter(card, filter.value)
			card.element.classList.toggle("btr-community-hidden", !show)
			card.element.parentElement?.append(card.element)

			if (show) {
				visible.push(card.element)
			}
		}

		shown(visible)
	}

	on(filter, "input", apply)
	on(sort, "change", apply)
	header.append(element)
}

interface Role {
	role: string
	rank: number
	members: number
}

const readRoles = (json: unknown): Map<number, Role> =>
	new Map(
		(listOf(json, "data", (entry) => entry) ?? []).flatMap((entry): Array<[number, Role]> => {
			const groupId = field(entry, "group", "id")

			return isId(groupId)
				? [
						[
							groupId,
							{
								role: String(field(entry, "role", "name") ?? ""),
								rank: Number(field(entry, "role", "rank")) || 0,
								members: Number(field(entry, "group", "memberCount")) || 0,
							},
						],
					]
				: []
		}),
	)

// Roblox's own profile shows communities as a row of tiles.
const TILE = "[id='collection-carousel-item'], [class*='-carouselItem']"

/** Roblox's profile layout: each tile gets its role, and the section gets the same controls. */
export const initRobloxLayoutCommunities = (userId: number, signal: AbortSignal): void => {
	const url = `https://groups.roblox.com/v1/users/${userId}/groups/roles`
	const roles = waitForRobloxResponse((responseUrl) => responseUrl.startsWith(url))
		.then(async (json) => json ?? { data: await orNull(api.groups.rolesOf({ userId })) })
		.then(readRoles)

	let byGroup = new Map<number, Role>()

	const groupIdOf = (tile: Element) =>
		Number(
			tile
				.querySelector("a[href*='/communities/'], a[href*='/groups/']")
				?.getAttribute("href")
				?.match(/\/(?:communities|groups)\/(\d+)/)?.[1],
		)

	const cards = (): CommunityCard[] =>
		findAll<HTMLElement>(document, `.profile-communities :is(${TILE})`).flatMap((tile) => {
			const role = byGroup.get(groupIdOf(tile))
			const name = tile.querySelector(".base-tile-title")?.textContent?.trim() ?? ""
			return role ? [{ element: tile, name, ...role }] : []
		})

	void roles.then((found) => {
		byGroup = found

		if (signal.aborted) {
			return
		}

		watch(
			`.profile-communities :is(${TILE})`,
			(tile) => {
				const role = byGroup.get(groupIdOf(tile))
				const metadata =
					tile.querySelector(".base-tile-metadata > div") ??
					tile.querySelector(".base-tile-metadata")

				// Roblox now lists the role itself on some tiles.
				const shown = [...(metadata?.children ?? [])].some(
					(line) => line.textContent?.trim() === role?.role,
				)

				if (role?.role && metadata && !shown && !metadata.querySelector(".btr-community-role")) {
					metadata.append(
						html`<div
							class="btr-community-role text-caption-medium content-muted text-truncate-end text-no-wrap"
						>
							${role.role}
						</div>`,
					)
				}
			},
			{ signal },
		)

		// Only worth it for more than a row's worth.
		if (found.size > 1) {
			watch(
				".profile-communities h2",
				(heading) => {
					const host = heading.parentElement

					// The heading shares its box with the carousel, so the controls sit in its top corner.
					if (host) {
						host.classList.add("btr-community-host")
						addCommunityControls(host, cards, () => {})
					}
				},
				{ signal },
			)
		}
	})
}

// The ReBTRoblox layout has its own communities section, which gets these itself.
export const robloxLayoutCommunitiesFeature = defineFeature({
	id: "robloxLayoutCommunities",
	settings: "profile.communityTools",
	pages: "profile",
	live: false,
	run({ params, settings, signal }) {
		const userId = Number(params[0])

		if (isId(userId) && !settings.isOn("profile.enabled")) {
			initRobloxLayoutCommunities(userId, signal)
		}
	},
})
