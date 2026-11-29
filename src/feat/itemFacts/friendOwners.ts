import { html } from "@/core/html"
import { formatNumber } from "@/core/util"
import { getUsers } from "@/rbx/requests"
import { xsrfFetch } from "@/rbx/RobloxApi"
import { getIcons } from "@/feat/privateGames/data"
import type { ItemRef } from "@/feat/hiddenPages/paths"
import { parseOwners } from "@/feat/itemFacts/parse"
import type { ShowFact } from "@/feat/itemFacts/rows"

const SOCIAL_PROOF = "https://apis.roblox.com/social-proof-api/v1/social-proof/entity/connections"

const STACK_SIZE = 3
/** Roblox's friend limit, so a loop of cursors can't run on. */
const MAX_OWNERS = 1000

const fetchOwners = async (item: ItemRef): Promise<{ ids: number[]; total: number } | null> => {
	const ids: number[] = []
	let total = 0
	let cursor = ""

	do {
		const json = await xsrfFetch(SOCIAL_PROOF, {
			method: "POST",
			credentials: "include",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				entityType: item.type,
				entityId: item.id,
				connectionType: "Friend",
				...(cursor && { cursor }),
			}),
			xsrf: true,
		})
			.then((res) => (res.ok ? res.json() : null))
			.catch(() => null)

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
	const overlay = html`<div
		class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop"
		data-state="open"
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="btr-item-owners-title"
			class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-item-owners-dialog"
			data-size="Medium"
			tabindex="-1"
		>
			<div class="absolute foundation-web-dialog-close-container">
				<button
					type="button"
					class="foundation-web-close-affordance flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus bg-over-media-100 padding-small radius-circle btr-item-owners-close"
					aria-label="Close"
				>
					<span class="icon icon-regular-x size-[var(--icon-size-medium)]"></span>
				</button>
			</div>
			<div class="padding-x-xlarge padding-top-xlarge padding-bottom-xlarge flex flex-col gap-medium">
				<h2 id="btr-item-owners-title" class="text-heading-small margin-none">
					${total === 1 ? "1 friend owns this" : `${formatNumber(total)} friends own this`}
				</h2>
				<div class="btr-item-owners-list flex flex-col"></div>
			</div>
		</div>
	</div>`

	overlay.$req(".btr-item-owners-list").append(...owners.map(ownerRow))

	const close = () => {
		document.removeEventListener("keydown", onKey, true)
		overlay.remove()
	}

	const onKey = (event: KeyboardEvent) => {
		if (event.key === "Escape") {
			event.stopPropagation()
			close()
		}
	}

	overlay.$req(".btr-item-owners-close").$on("click", close)
	overlay.$on("mousedown", (event: MouseEvent) => {
		if (event.target === overlay) {
			close()
		}
	})

	document.addEventListener("keydown", onKey, true)
	document.body.append(overlay)
	overlay.$req<HTMLElement>("[role=dialog]").focus()
}

export const showFriendOwners = async (item: ItemRef, show: ShowFact) => {
	const found = await fetchOwners(item)

	if (!found?.ids.length) {
		return
	}

	const [users, headshots] = await Promise.all([
		getUsers(found.ids),
		getIcons("users/avatar-headshot", "userIds", found.ids),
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

	button
		.$req(".btr-item-fact-stack")
		.append(...owners.slice(0, STACK_SIZE).map((owner) => face(owner, "btr-item-fact-face")))

	button.$on("click", () => openList(owners, found.total))
	show("friends", "Owned by", button)
}
