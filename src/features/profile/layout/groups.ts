import { html } from "@/dom/html"
import { btrLocalStorage } from "@/platform/localStorage"
import { formatNumber, formatUrlName, ready } from "@/util"
import { addCommunityControls, type CommunityCard } from "@/features/profile/communityTools"
import type { Layout } from "@/features/profile/layout/types"
import { createPager } from "@/ui/pager"
import { EMPTY_NOTE, TILE_META, TILE_THUMB, TILE_TITLE } from "@/features/profile/layout/template"
import { loggedInUserPromise } from "@/runtime/user"
import { BATCH, chunks } from "@/api/helpers"
import { api } from "@/api"
import { thumbnails } from "@/api/cache"
import { req, toArray } from "@/dom/query"
import { field, isId, isRecord } from "@/api/check"

const PAGE_SIZE = 8
const OWN_COMMUNITIES_KEPT = 10 * 60e3

interface Membership {
	group: { id: number; name: string; memberCount: number }
	role: { name: string; rank: number }
	isPrimaryGroup: boolean
}

const readMembership = (entry: unknown): Membership | null => {
	const group = field(entry, "group")
	const role = field(entry, "role")

	return isRecord(group) && isId(group["id"]) && isRecord(role)
		? {
				group: {
					id: group["id"],
					name: String(group["name"]),
					memberCount: Number(group["memberCount"]),
				},
				role: { name: String(role["name"]), rank: Number(role["rank"]) },
				isPrimaryGroup: field(entry, "isPrimaryGroup") === true,
			}
		: null
}

const getOwnCommunities = async (me: number): Promise<Set<number>> => {
	const cached = btrLocalStorage.getItem<number[]>(`ownCommunities-${me}`)

	if (cached) {
		return new Set(cached)
	}

	try {
		const ids = (await api.groups.rolesOf({ userId: me })).map((entry) => entry.group.id)

		btrLocalStorage.setItem(`ownCommunities-${me}`, ids, { expires: Date.now() + OWN_COMMUNITIES_KEPT })
		return new Set(ids)
	} catch {
		return new Set()
	}
}

const communityCard = ({ group, role }: Membership, mutual: boolean) => {
	const card = html` <div class="card">
		<a
			class="card-link"
			href="/communities/${group.id}/${formatUrlName(group.name)}"
			title="${group.name}"
		>
			<div class="${TILE_THUMB}">
				<img class="card-thumb" />
			</div>
			<div class="${TILE_TITLE}">${group.name}</div>
			<div class="btr-card-meta padding-top-xsmall">
				<div class="${TILE_META}">
					${formatNumber(group.memberCount)} ${group.memberCount === 1 ? "Member" : "Members"}
				</div>
				<div class="${TILE_META}">${role.name}</div>
			</div>
		</a>
	</div>`

	if (mutual) {
		card.classList.add("btr-mutual-group")
		req(card, ".card-thumb-container").append(html`<span class="btr-mutual-badge">Mutual</span>`)
	}

	return card
}

/** Their communities, shared ones then their primary first, with the community tools on top. */
export const initGroups = ({ ctx, root, userId }: Layout): void => {
	const groups = req(root, ".btr-profile-groups")
	const list = req(groups, ".btr-card-list")
	list.setAttribute("ng-non-bindable", "")

	const pager = createPager({ onPage: loadPage })
	list.after(pager.element)

	function loadPage(page: number) {
		pager.setPage(page)

		// Cards the community filter leaves out take no place on any page.
		const children = toArray(list.children)
		const shown = children.filter((obj) => !obj.classList.contains("btr-community-hidden"))

		for (const obj of children) {
			;(obj as HTMLElement).style.display = "none"
		}

		for (const [index, obj] of shown.entries()) {
			;(obj as HTMLElement).style.display = Math.floor(index / PAGE_SIZE) + 1 === page ? "" : "none"
		}
	}

	// Skipped on your own profile, where every one would match.
	const mineReady: Promise<Set<number>> = ctx.settings.isOn("profile.mutualCommunities")
		? loggedInUserPromise.then((me) =>
				me > 0 && me !== userId ? getOwnCommunities(me) : new Set<number>(),
			)
		: Promise.resolve(new Set<number>())

	ready(() => {
		// Roblox only loads this list for its own communities section, which this layout replaces.
		void api.groups.rolesOf({ userId }).then(async (roles) => {
			const mine = await mineReady
			const memberships = roles.flatMap((entry) => readMembership(entry) ?? [])

			const numGroups = memberships.length

			pager.setPages(Math.floor((numGroups - 1) / PAGE_SIZE) + 1)
			if (numGroups === 0) {
				list.replaceChildren(html`<div class="${EMPTY_NOTE}">This user is in no communities</div>`)
				return
			}

			list.replaceChildren()

			const thumbs: Record<number, HTMLImageElement> = {}
			const communityCards: CommunityCard[] = []
			// Shared ones lead, even ahead of their primary community; that one comes next.
			const rank = (entry: Membership) =>
				(mine.has(entry.group.id) ? 0 : 2) + (entry.isPrimaryGroup ? 0 : 1)
			const sorted = memberships.toSorted((a, b) => rank(a) - rank(b))

			const mutual = sorted.filter((entry) => mine.has(entry.group.id)).length
			if (mutual) {
				req(groups, "h2").append(html`<span class="btr-mutual-count">· ${mutual} mutual</span>`)
			}

			for (const [index, entry] of sorted.entries()) {
				const { group, role } = entry
				const card = communityCard(entry, mine.has(group.id))

				card.style.display = index < PAGE_SIZE ? "" : "none"
				thumbs[group.id] = req<HTMLImageElement>(card, ".card-thumb")

				list.append(card)
				communityCards.push({
					element: card,
					name: group.name,
					role: role.name,
					rank: role.rank,
					members: group.memberCount,
					mutual: mine.has(group.id),
				})
			}

			if (ctx.settings.isOn("profile.communityTools") && communityCards.length > 1) {
				addCommunityControls(
					req(groups, ".btr-section-header"),
					() => communityCards,
					(visible) => {
						pager.setPages(Math.max(1, Math.floor((visible.length - 1) / PAGE_SIZE) + 1))
						loadPage(1)
					},
				)
			}

			list.style.minHeight = `${list.scrollHeight + 1}px`

			for (const batch of chunks(Object.keys(thumbs), BATCH.thumbnails)) {
				const found = await thumbnails.lookupMany("GroupIcon", batch.map(Number), "150x150")

				for (const thumbInfo of found) {
					const thumb = thumbs[thumbInfo.targetId]

					if (thumb && thumbInfo.imageUrl) {
						thumb.src = thumbInfo.imageUrl
					} else {
						thumb?.parentElement?.classList.add("icon-blocked")
					}
				}
			}
		})
	})
}
