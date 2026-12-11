import type { InjectedTable } from "@/pageWorld/functions"
import { hijackXHR } from "@/pageWorld/hooks"
import { reactHook } from "@/pageWorld/react"
import { pinFirst, withPins } from "@/features/profile/pinOrder"
import { fields } from "@/pageWorld/types"
import { answerChanged } from "@/pageWorld/shape"

// The user's own lists only: Home's row, their friends page and their profile's row.
const FRIEND_LIST = /^https:\/\/friends\.roblox\.com\/v1\/users\/(\d+)\/friends(\/find|\/online)?(?:\?|$)/i
const MAX_PINS = 200

let owner = 0
let pinned: number[] = []
let hooked = false

// The row reads one page of friends. The friends page reads them all, so it would show added pins twice.
const isRowsFirstPage = (url: string) =>
	!new URL(url).searchParams.get("cursor") && !/\/friends/i.test(location.pathname)

// The same array each render while the pins stay, as the row redraws whenever its list changes.
const ordered = new WeakMap<object, { pins: number[]; list: unknown[] }>()

const orderRow = (list: unknown[]) => {
	let entry = ordered.get(list)

	if (entry?.pins !== pinned) {
		entry = { pins: pinned, list: pinFirst(list, pinned) }
		ordered.set(list, entry)
	}

	return entry.list
}

const hook = () => {
	hijackXHR((request) => {
		const match = FRIEND_LIST.exec(String(request.url))

		if (!match || Number(match[1]) !== owner) {
			return
		}

		const addMissing = match[2]?.toLowerCase() === "/find" && isRowsFirstPage(String(request.url))

		request.onResponse.push((json) => {
			const answer = fields(json)
			const key = Array.isArray(answer?.["data"]) ? "data" : "PageItems"
			const list = answer?.[key]

			if (!answer || !Array.isArray(list)) {
				answerChanged(request, "pinFriends", "friend list")
			} else if (pinned.length) {
				answer[key] = addMissing ? withPins(list, pinned) : pinFirst(list, pinned)
			}
		})
	})

	// The row puts online friends first and draws only as many as fit.
	reactHook.hijackConstructor<{ friendsList?: unknown; isOwnUser?: unknown }>(
		(props) => Array.isArray(props.friendsList) && props.isOwnUser === true && "carouselName" in props,
		(target, thisArg, args) => {
			const props = args[0]

			if (pinned.length && Array.isArray(props.friendsList)) {
				args[0] = { ...props, friendsList: orderRow(props.friendsList) }
			}

			return target.apply(thisArg, args)
		},
	)
}

export const pinnedFriendsFunctions = {
	// Reordering what Roblox loads, as its rows only draw the first few friends.
	pinFriends: (userId: number, ids: number[]) => {
		if (!Number.isSafeInteger(userId) || !Array.isArray(ids)) {
			return
		}

		owner = userId
		pinned = ids.filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, MAX_PINS)

		if (!hooked) {
			hooked = true
			hook()
		}
	},
} satisfies InjectedTable
