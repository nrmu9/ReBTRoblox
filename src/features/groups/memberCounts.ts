import { api, orNull } from "@/api"
import { defineFeature } from "@/runtime/define"
import { btrLocalStorage } from "@/platform/localStorage"
import { loggedInUserPromise } from "@/runtime/user"
import { formatNumber } from "@/util"
import { observe, watch } from "@/dom/watch"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { find } from "@/dom/query"
import { isInt } from "@/api/check"
import { readGroupDetails } from "@/api/endpoints/groups"
import { putRecent, readRecent } from "@/util/recent"
import { memberships } from "@/features/groups/memberships"
import { DAY } from "@/util/time"
import { type GroupId, toGroupId } from "@/api/ids"

// A count Roblox shortened, like "13.5M+ Members". The words after it stay as Roblox wrote them.
const ROUNDED_COUNT = /^([\d.,]+[KMB]?\+?)(\s.*)$/i

// Remembered so a page shows exact counts as soon as Roblox draws its rounded ones.
const COUNTS_KEY = "memberCounts"
const COUNTS_KEPT = 200
const COUNTS_KEPT_FOR = 30 * DAY

// Read on first use. Every page has this code but only communities need it.
let savedCounts: Map<string, number> | undefined
const memberCounts = (): Map<string, number> =>
	(savedCounts ??= readRecent(btrLocalStorage.getItem(COUNTS_KEY), isInt))
const countUpdaters = new Set<() => void>()

const learnCounts = (entries: Array<[string, number | null | undefined]>) => {
	const valid = entries.filter((entry): entry is [string, number] => isInt(entry[1]))
	const kept = putRecent(memberCounts(), valid, COUNTS_KEPT)
	btrLocalStorage.setItem(COUNTS_KEY, kept, { expires: Date.now() + COUNTS_KEPT_FOR })

	for (const update of countUpdaters) {
		update()
	}
}

/** Only counts in Roblox's rounded form or already rewritten ones are touched. */
const watchedCounts = new WeakSet<HTMLElement>()
const showExactCount = (element: HTMLElement, groupId: string, signal: AbortSignal) => {
	if (watchedCounts.has(element)) {
		return
	}

	watchedCounts.add(element)

	const apply = () => {
		const count = memberCounts().get(groupId)
		const match = ROUNDED_COUNT.exec(element.textContent?.trim() ?? "")

		if (count === undefined || !match || element.childElementCount !== 0) {
			return
		}

		const text = `${formatNumber(count)}${match[2]}`
		if (element.textContent !== text) {
			element.textContent = text
		}
	}

	observe(element, { characterData: true, childList: true, subtree: true }, apply, { signal })
	countUpdaters.add(apply)
	apply()

	// React can keep the element for the next community's page, which watches it again.
	signal.addEventListener("abort", () => {
		watchedCounts.delete(element)
		countUpdaters.delete(apply)
	})
}

/** Both counts come from responses Roblox asks for anyway. They arrive before it draws the counts. */
const showExactMemberCounts = (groupId: GroupId, signal: AbortSignal) => {
	const url = `https://groups.roblox.com/v1/groups/${groupId}`

	watch(
		".group-profile-header button.radius-circle",
		(button) => showExactCount(button, String(groupId), signal),
		{ signal },
	)

	watch<HTMLAnchorElement>(
		".groups-list-item",
		(item) => {
			const id = item.getAttribute("href")?.match(/\/communities\/(\d+)/)?.[1]
			const label = find(item, ".text-body-medium .text-body-medium, span.text-body-medium")

			if (id && label) {
				showExactCount(label, id, signal)
			}
		},
		{ signal },
	)

	waitForRobloxResponse((responseUrl) => responseUrl === url)
		.then((json) => (json ? readGroupDetails(json) : orNull(api.groups.details({ groupId }))))
		.then((group) => learnCounts([[String(groupId), group?.memberCount]]))
		.catch(() => {})

	loggedInUserPromise
		.then((userId) => (userId > 0 ? memberships(userId) : null))
		.then((found) =>
			learnCounts((found ?? []).map((entry) => [String(entry.group.id), entry.group.memberCount])),
		)
		.catch(() => {})
}

/** Exact member counts for the community and the ones in your list. */
export const exactMemberCountsFeature = defineFeature({
	id: "exactMemberCounts",
	settings: ["groups.enabled", "groups.exactCounts"],
	pages: "groups",
	live: false,
	run({ params, signal }) {
		const groupId = toGroupId(Number.parseInt(params[0] ?? "", 10))

		if (Number.isSafeInteger(groupId)) {
			showExactMemberCounts(groupId, signal)
		}
	},
})
