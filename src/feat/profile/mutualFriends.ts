import { defineFeature } from "@/core/features/define"
import { profileViewer } from "@/feat/profile/viewer"
import { observe, watch } from "@/core/watch"
import { STATE_LAYER } from "@/ui/stateLayer"
import { html } from "@/core/html"
import { formatNumber } from "@/core/util"
import { getHeadshots, getMutualFriendIds } from "@/feat/profile/social"
import { req } from "@/core/query"

const FACES_SHOWN = 3

export const MUTUALS_HASH = "#!/mutuals"

// Roblox shows its own mutual count only some of the time, so it's hidden beside ours.
const hideRobloxMutualCount = (row: Element, ours: Element) => {
	// By index, as a content script can't iterate a page's list in Firefox.
	for (let index = 0; index < row.children.length; index++) {
		const item = row.children[index] as HTMLElement

		if (item !== ours && /mutual/i.test(item.textContent ?? "")) {
			item.hidden = true
		}
	}
}

export const initMutualFriends = async (me: number, userId: number, signal: AbortSignal): Promise<void> => {
	const ids = await getMutualFriendIds(me, userId)

	if (!ids?.length || signal.aborted) {
		return
	}

	const faces = await getHeadshots(ids.slice(0, FACES_SHOWN), "48x48")

	if (signal.aborted) {
		return
	}

	const label = `${formatNumber(ids.length)} Mutual`

	watch(
		".user-profile-header > .flex-nowrap",
		(row) => {
			if (row.querySelector(":scope > .btr-mutual-friends")) {
				return
			}

			const count = html<HTMLAnchorElement>`<a
				class="btr-mutual-friends relative clip group/interactable focus-visible:outline-focus cursor-pointer flex justify-center items-center radius-circle stroke-none padding-left-medium padding-right-medium height-800 text-label-medium bg-shift-300 content-action-utility"
				href="/users/${userId}/friends${MUTUALS_HASH}"
				title="${ids.length === 1 ? "A friend" : "Friends"} you have in common"
				><div aria-hidden="true" class="${STATE_LAYER}"></div>
				<span class="btr-mutual-faces" aria-hidden="true"></span>
				<span class="padding-y-xsmall text-no-wrap text-truncate-end">${label}</span></a
			>`

			const faceList = req(count, ".btr-mutual-faces")

			for (const id of ids.slice(0, FACES_SHOWN)) {
				const url = faces.get(id)

				if (url) {
					faceList.append(html`<img class="radius-circle bg-shift-200" src="${url}" alt="" />`)
				}
			}

			row.append(count)
			hideRobloxMutualCount(row, count)
			const options = { childList: true, subtree: true, characterData: true }
			observe(row, options, () => hideRobloxMutualCount(row, count), { signal })
		},
		{ signal },
	)
}

export const mutualFriendsFeature = defineFeature({
	id: "mutualFriends",
	settings: "profile.mutualFriends",
	pages: "profile",
	live: false,
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (viewer && !viewer.own) {
			await initMutualFriends(viewer.me, viewer.userId, ctx.signal)
		}
	},
})
