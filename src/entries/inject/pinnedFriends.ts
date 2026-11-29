import type { InjectedTable } from "@/entries/inject/functions"
import { hijackXHR } from "@/entries/inject/hooks"
import { pinFirst } from "@/feat/profile/pinOrder"

// Your own lists only: Home's row, your friends page and your profile's row.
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
		hijackXHR((request: any) => {
			const listOf = FRIEND_LIST.exec(String(request.url))?.[1]

			if (!listOf || Number(listOf) !== owner) {
				return
			}

			request.onResponse.push((json: any) => {
				for (const key of ["data", "PageItems"]) {
					if (pinned.length && Array.isArray(json?.[key])) {
						json[key] = pinFirst(json[key], pinned)
					}
				}
			})
		})
	},
} satisfies InjectedTable
