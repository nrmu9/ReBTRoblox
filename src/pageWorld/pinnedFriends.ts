import type { InjectedTable } from "@/pageWorld/functions"
import { hijackXHR } from "@/pageWorld/hooks"
import { pinFirst } from "@/features/profile/pinOrder"
import { fields } from "@/pageWorld/types"
import { answerChanged } from "@/pageWorld/shape"

// The user's own lists only: Home's row, their friends page and their profile's row.
const FRIEND_LIST = /^https:\/\/friends\.roblox\.com\/v1\/users\/(\d+)\/friends(?:\/find|\/online)?(?:\?|$)/i
const MAX_PINS = 200

let owner = 0
let pinned: number[] = []
let hooked = false

export const pinnedFriendsFunctions = {
	// Reordering what Roblox loads, as its rows only draw the first few friends.
	pinFriends: (userId: number, ids: number[]) => {
		if (!Number.isSafeInteger(userId) || !Array.isArray(ids)) {
			return
		}

		owner = userId
		pinned = ids.filter((id) => Number.isSafeInteger(id)).slice(0, MAX_PINS)

		if (hooked) {
			return
		}

		hooked = true
		hijackXHR((request) => {
			const listOf = FRIEND_LIST.exec(String(request.url))?.[1]

			if (!listOf || Number(listOf) !== owner) {
				return
			}

			request.onResponse.push((json) => {
				const answer = fields(json)
				const key = Array.isArray(answer?.["data"]) ? "data" : "PageItems"
				const list = answer?.[key]

				if (!answer || !Array.isArray(list)) {
					answerChanged(request, "pinFriends", "friend list")
				} else if (pinned.length) {
					answer[key] = pinFirst(list, pinned)
				}
			})
		})
	},
} satisfies InjectedTable
