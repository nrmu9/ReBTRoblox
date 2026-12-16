import { html } from "@/dom/html"
import { formatNumber, formatUrlName, ready } from "@/util"
import { addCommunityControls, type CommunityCard } from "@/features/profile/communityTools"
import type { Layout } from "@/features/profile/layout/types"
import { createPager } from "@/ui/pager"
import { EMPTY_NOTE, TILE_META, TILE_THUMB, TILE_TITLE } from "@/features/profile/layout/template"
import { loggedInUserPromise } from "@/runtime/user"
import { BATCH, chunks } from "@/api/helpers"
import { memberships, ownCommunityIds } from "@/features/groups/memberships"
import { thumbnails } from "@/api/cache"
import { findAll, req } from "@/dom/query"
import type { GroupMembership } from "@/api/endpoints/groups"

const PAGE_SIZE = 8
const OTHER_FILTER = "btr-filtered-out"

interface Membership {
	group: { id: number; name: string; memberCount: number }
	role: { name: string; rank: number }
	isPrimaryGroup: boolean
}

const readMembership = ({ group, role, isPrimaryGroup }: GroupMembership): Membership => ({
	group: { id: group.id, name: group.name, memberCount: group.memberCount ?? 0 },
	role,
	isPrimaryGroup,
})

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

	// Our filter and Rayward's leave cards out with these classes.
	const isShown = (card: Element) =>
		!card.classList.contains("btr-community-hidden") && !card.classList.contains(OTHER_FILTER)

	const noMatch = html`<div class="${EMPTY_NOTE}">No communities match</div>`

	function repage() {
		const count = findAll(list, "> .card").filter(isShown).length
		pager.setPages(Math.max(1, Math.floor((count - 1) / PAGE_SIZE) + 1))
		loadPage(1)
	}

	// Tells Rayward it may mark cards with its class.
	groups.toggleAttribute("data-btr-filterable", true)
	new MutationObserver((records) => {
		const changed = records.some(
			({ target, oldValue }) =>
				target instanceof Element &&
				target.parentElement === list &&
				(oldValue ?? "").split(" ").includes(OTHER_FILTER) !==
					target.classList.contains(OTHER_FILTER),
		)

		if (changed) {
			repage()
		}
	}).observe(list, { attributes: true, attributeFilter: ["class"], attributeOldValue: true, subtree: true })

	function loadPage(page: number) {
		pager.setPage(page)

		// Cards a filter leaves out take no place on any page.
		const children = findAll(list, "> .card")
		const shown = children.filter(isShown)

		if (children.length && !shown.length) {
			list.append(noMatch)
		} else {
			noMatch.remove()
		}

		for (const obj of children) {
			obj.style.display = "none"
		}

		for (const [index, obj] of shown.entries()) {
			obj.style.display = Math.floor(index / PAGE_SIZE) + 1 === page ? "" : "none"
		}
	}

	// Skipped on your own profile, where every one would match.
	const mineReady: Promise<Set<number>> = ctx.settings.isOn("profile.mutualCommunities")
		? loggedInUserPromise.then((me) =>
				me > 0 && me !== userId ? ownCommunityIds(me, { reuse: false }) : new Set<number>(),
			)
		: Promise.resolve(new Set<number>())

	ready(() => {
		// Roblox only loads this list for its own communities section, which this layout replaces.
		void memberships(userId, { reuse: false }).then(async (roles) => {
			if (!roles) {
				list.replaceChildren(
					html`<div class="${EMPTY_NOTE}">Couldn't load this user's communities</div>`,
				)
				return
			}

			const mine = await mineReady
			const memberships = roles.map(readMembership)

			const numGroups = memberships.length

			pager.setPages(Math.floor((numGroups - 1) / PAGE_SIZE) + 1)
			if (numGroups === 0) {
				list.replaceChildren(html`<div class="${EMPTY_NOTE}">This user is in no communities</div>`)
				return
			}

			list.replaceChildren()

			const thumbs: Record<number, HTMLImageElement> = {}
			const communityCards: CommunityCard[] = []
			// Shared ones lead, even ahead of their primary community. That one comes next.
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
				thumbs[group.id] = req(card, "img.card-thumb")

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
				addCommunityControls(req(groups, ".btr-section-header"), () => communityCards, repage)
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
