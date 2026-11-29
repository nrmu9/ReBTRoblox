import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { formatNumber } from "@/core/util"
import { getHeadshots, getMutualFriendIds } from "@/feat/profile/social"

/** How many faces the count shows before the number. */
const FACES_SHOWN = 3

/** The hash of the friends page tab that lists them, added by mutualsTab.ts. */
export const MUTUALS_HASH = "#!/mutuals"

// Roblox's own count of mutual friends, which it shows only some of the time,
// would sit in the same row. Ours always shows, so theirs is hidden beside it.
const hideRobloxMutualCount = (row: Element, ours: Element) => {
	// By index, as a content script can't iterate a page's list in Firefox.
	for (let index = 0; index < row.children.length; index++) {
		const item = row.children[index] as HTMLElement

		if (item !== ours && /mutual/i.test(item.textContent ?? "")) {
			item.hidden = true
		}
	}
}

/**
 * Adds how many friends you have in common with `userId` after their friend,
 * follower and following counts, linking to them on their friends page.
 */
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

			// Built like the counts beside it.
			const count = html<HTMLAnchorElement>`<a
				class="btr-mutual-friends relative clip group/interactable focus-visible:outline-focus cursor-pointer flex justify-center items-center radius-circle stroke-none padding-left-medium padding-right-medium height-800 text-label-medium bg-shift-300 content-action-utility"
				href="/users/${userId}/friends${MUTUALS_HASH}"
				title="${ids.length === 1 ? "A friend" : "Friends"} you have in common"
				><div
					aria-hidden="true"
					class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
				></div>
				<span class="btr-mutual-faces" aria-hidden="true"></span>
				<span class="padding-y-xsmall text-no-wrap text-truncate-end">${label}</span></a
			>`

			const faceList = count.$req(".btr-mutual-faces")

			for (const id of ids.slice(0, FACES_SHOWN)) {
				const url = faces.get(id)

				if (url) {
					faceList.append(html`<img class="radius-circle bg-shift-200" src="${url}" alt="" />`)
				}
			}

			row.append(count)
			hideRobloxMutualCount(row, count)
			new MutationObserver(() => hideRobloxMutualCount(row, count)).observe(row, {
				childList: true,
				subtree: true,
				characterData: true,
			})
		},
		{ signal },
	)
}
