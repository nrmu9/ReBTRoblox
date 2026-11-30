import { api, orNull } from "@/api"
import { defineFeature } from "@/runtime/define"
import { btrLocalStorage } from "@/platform/localStorage"
import { loggedInUserPromise } from "@/runtime/user"
import { formatNumber } from "@/util"
import { observe, watch } from "@/dom/watch"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { find } from "@/dom/query"
import { field, listOf } from "@/api/check"

// A count Roblox shortened, "13.5M+ Members"; the words after stay as Roblox wrote them.
const ROUNDED_COUNT = /^([\d.,]+[KMB]?\+?)(\s.*)$/i

// Remembered so a page shows exact counts as soon as Roblox draws its rounded ones.
const COUNTS_KEY = "memberCounts"
const COUNTS_KEPT = 200
const COUNTS_KEPT_FOR = 30 * 86400e3
const OWN_COMMUNITIES_KEPT_FOR = 10 * 60e3

// Read on first use: every page has this code, and only communities need it.
let savedCounts: Map<string, number> | undefined
const memberCounts = (): Map<string, number> =>
	(savedCounts ??= new Map(
		Object.entries(btrLocalStorage.getItem<Record<string, number>>(COUNTS_KEY) ?? {}),
	))
const countUpdaters = new Set<() => void>()

const learnCounts = (entries: Iterable<[string, unknown]>) => {
	for (const [id, count] of entries) {
		if (typeof count === "number" && Number.isSafeInteger(count)) {
			memberCounts().set(id, count)
		}
	}

	const kept = Object.fromEntries([...memberCounts()].slice(-COUNTS_KEPT))
	btrLocalStorage.setItem(COUNTS_KEY, kept, { expires: Date.now() + COUNTS_KEPT_FOR })

	for (const update of countUpdaters) {
		update()
	}
}

/** Only a count in Roblox's rounded form, or one already rewritten, is touched. */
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

/** Both are answers Roblox asks for anyway, in before it draws the counts. */
const showExactMemberCounts = (groupId: number, signal: AbortSignal) => {
	const url = `https://groups.roblox.com/v1/groups/${groupId}`

	watch("button.radius-circle", (button) => showExactCount(button, String(groupId), signal), { signal })

	watch<HTMLAnchorElement>(
		".groups-list-item",
		(item) => {
			const id = item.getAttribute("href")?.match(/\/communities\/(\d+)/)?.[1]
			const label = find<HTMLElement>(
				item,
				".text-body-medium .text-body-medium, span.text-body-medium",
			)

			if (id && label) {
				showExactCount(label, id, signal)
			}
		},
		{ signal },
	)

	waitForRobloxResponse((responseUrl) => responseUrl === url)
		.then((json) => json ?? orNull(api.groups.details({ groupId })))
		.then((group) => learnCounts([[String(groupId), field(group, "memberCount")]]))
		.catch(() => {})

	loggedInUserPromise
		.then(async (userId) => {
			if (userId <= 0) {
				return null
			}

			// Roblox loads your communities for its own list; that answer is read, not asked again.
			const json =
				(await waitForRobloxResponse((url) =>
					url.includes(`groups.roblox.com/v1/users/${userId}/groups/roles`),
				)) ?? (await api.groups.rolesOf({ userId }).then((data) => ({ data })))

			const entries = field(json, "data")

			if (Array.isArray(entries)) {
				btrLocalStorage.setItem(
					`ownCommunities-${userId}`,
					entries.map((entry: unknown) => field(entry, "group", "id")),
					{ expires: Date.now() + OWN_COMMUNITIES_KEPT_FOR },
				)
			}

			return json
		})
		.then((json) => {
			learnCounts(
				listOf(json, "data", (entry) => entry)?.map(
					(entry) =>
						[String(field(entry, "group", "id")), field(entry, "group", "memberCount")] as [
							string,
							unknown,
						],
				) ?? [],
			)
		})
		.catch(() => {})
}

/** The community's member count, and those in your list, as exact numbers. */
export const exactMemberCountsFeature = defineFeature({
	id: "exactMemberCounts",
	settings: ["groups.enabled", "groups.exactCounts"],
	pages: "groups",
	live: false,
	run({ params, signal }) {
		const groupId = Number.parseInt(params[0] ?? "", 10)

		if (Number.isSafeInteger(groupId)) {
			showExactMemberCounts(groupId, signal)
		}
	},
})
