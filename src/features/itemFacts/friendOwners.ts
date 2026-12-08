import { html } from "@/dom/html"
import { formatNumber } from "@/util"
import { users as userCache } from "@/api/cache"
import { api, orNull } from "@/api"
import { getIcons } from "@/features/privateGames/data"
import type { ItemRef } from "@/features/hiddenPages/paths"
import { parseOwners } from "@/features/itemFacts/parse"
import type { ShowFact } from "@/features/itemFacts/rows"
import { dialog } from "@/ui/dialog"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import type { UserId } from "@/api/ids"

const STACK_SIZE = 3
/** Roblox's friend limit. It also stops a cursor loop from running forever. */
const MAX_OWNERS = 1000

const fetchOwners = async (item: ItemRef): Promise<{ ids: UserId[]; total: number } | null> => {
	const ids: UserId[] = []
	let total = 0
	let cursor = ""

	do {
		const json = await orNull(api.profiles.friendOwners({ type: item.type, id: item.id, cursor }))

		const page = parseOwners(json)

		if (!page) {
			return ids.length ? { ids, total: Math.max(total, ids.length) } : null
		}

		ids.push(...page.ids)
		total = Math.max(total, page.total)
		cursor = page.cursor
	} while (cursor && ids.length < MAX_OWNERS)

	return { ids, total: Math.max(total, ids.length) }
}

interface Owner {
	id: number
	name: string
	displayName: string
	headshot: string | undefined
}

const face = (owner: Owner, className: string) => {
	const circle = html`<span class="${className} radius-circle bg-shift-300"></span>`

	if (owner.headshot) {
		circle.append(html`<img src="${owner.headshot}" alt="" />`)
	}

	return circle
}

const ownerRow = (owner: Owner) => {
	const row = html`<a
		class="btr-item-owner flex items-center gap-medium padding-small radius-medium"
		href="/users/${owner.id}/profile"
	>
		<span class="flex flex-col min-width-0">
			<span class="text-title-medium content-emphasis text-truncate-end text-no-wrap"
				>${owner.displayName}</span
			>
			<span class="text-body-small content-muted text-truncate-end text-no-wrap">@${owner.name}</span>
		</span>
	</a>`

	row.prepend(face(owner, "btr-item-owner-headshot"))
	return row
}

const openList = (owners: Owner[], total: number) => {
	const list = html`<div class="btr-item-owners-list flex flex-col"></div>`
	list.append(...owners.map(ownerRow))

	dialog({
		title: total === 1 ? "1 friend owns this" : `${formatNumber(total)} friends own this`,
		body: [list],
		size: "medium",
		className: "btr-item-owners-dialog",
	})
}

export const showFriendOwners = async (item: ItemRef, show: ShowFact) => {
	const found = await fetchOwners(item)

	if (!found?.ids.length) {
		return
	}

	const [users, headshots] = await Promise.all([
		userCache.list(found.ids),
		getIcons("AvatarHeadShot", found.ids),
	])

	const byId = new Map(users.map((user) => [user.id, user]))
	const owners: Owner[] = found.ids.map((id) => ({
		id,
		name: byId.get(id)?.name ?? String(id),
		displayName: byId.get(id)?.displayName ?? byId.get(id)?.name ?? String(id),
		headshot: headshots.get(id),
	}))

	const button = html`<button type="button" class="btr-item-fact-owners text-link">
		<span class="btr-item-fact-stack"></span>
		<span>${found.total === 1 ? "1 friend" : `${formatNumber(found.total)} friends`}</span>
	</button>`

	req(button, ".btr-item-fact-stack").append(
		...owners.slice(0, STACK_SIZE).map((owner) => face(owner, "btr-item-fact-face")),
	)

	on(button, "click", () => openList(owners, found.total))
	show("friends", "Owned by", button)
}
