import type { InjectedTable } from "@/pageWorld/functions"
import { hijackFunction, hijackXHR } from "@/pageWorld/hooks"
import { fiberOf, fields, type Fiber } from "@/pageWorld/types"
import { answerChanged } from "@/pageWorld/shape"
import { SECOND } from "@/util/time"
import { isFunction } from "@/util/unknown"

// The friends page asks for one page of ids at a time. With an order set, each page comes from it.

const FIND = /^\/v1\/users\/(\d+)\/friends\/find$/i
const CURSOR = "btr:"
/** Anything else, such as a trusted friends filter, is a list this doesn't order. */
const PLAIN_KEYS = ["limit", "cursor", "userSort"]
/** Longer than any order takes to work out, short enough that a lost one costs little. */
const HOLD_FOR = 10 * SECOND
const MAX_IDS = 5000
const MAX_DEPTH = 40

let owner = 0
let order: number[] | null = null
let waiting = false
/** The order the shown page came from: undefined until one came through here. */
let served: number[] | null | undefined
let hooked = false

const held = new Set<() => void>()
const holding = new WeakSet<XMLHttpRequest>()
let opening: XMLHttpRequest | null = null
let holdTimer: ReturnType<typeof setTimeout> | undefined

const release = () => {
	clearTimeout(holdTimer)
	const sends = [...held]
	held.clear()
	sends.forEach((send) => send())
}

/** Roblox's list asks again from the first page, as it does after an unfriend. */
const refreshList = () => {
	let fiber: Fiber | null = fiberOf(document.querySelector("#friends-web-app .friends-content"))

	for (let depth = 0; fiber && depth < MAX_DEPTH; depth++, fiber = fiber.return) {
		const refresh = fiber.memoizedProps?.["refreshFriendsList"]

		if (isFunction(refresh)) {
			refresh()
			return
		}
	}
}

const pageFrom = (list: number[], offset: number, limit: number) => {
	const end = offset + limit

	return {
		PreviousCursor: offset > 0 ? CURSOR + Math.max(0, offset - limit) : null,
		PageItems: list.slice(offset, end).map((id) => ({ id })),
		NextCursor: end < list.length ? CURSOR + end : null,
		HasMore: end < list.length,
	}
}

const hook = () => {
	hijackXHR((request) => {
		const url = new URL(String(request.url), location.href)
		const listOf = url.hostname === "friends.roblox.com" ? FIND.exec(url.pathname)?.[1] : undefined
		let plain = true
		url.searchParams.forEach((_, key) => (plain &&= PLAIN_KEYS.includes(key)))

		// Rayward answers with the friends its filter leaves.
		if (!listOf || Number(listOf) !== owner || !plain || request.answered) {
			return
		}

		const cursor = url.searchParams.get("cursor") ?? ""
		const own = cursor.startsWith(CURSOR)

		// Roblox would refuse a cursor of ours, even one left from an order since dropped.
		if (own) {
			url.searchParams.set("cursor", "")
			request.url = url.toString()
		}

		// Roblox's own cursors are from a page shown before the order came.
		if ((!order && !waiting) || (cursor && cursor !== "undefined" && !own)) {
			return
		}

		const offset = own ? Math.max(0, Number(cursor.slice(CURSOR.length)) || 0) : 0
		const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 18))

		if (waiting && !order && opening) {
			holding.add(opening)
		}

		request.onResponse.push((json) => {
			const answer = fields(json)
			served = order

			if (!answer || !Array.isArray(answer["PageItems"])) {
				answerChanged(request, "friendsListOrder", "friends/find page")
				return
			}

			if (order) {
				Object.assign(answer, pageFrom(order, offset, limit))
			}
		})
	})

	hijackFunction(XMLHttpRequest.prototype, "open", (target, thisArg, args) => {
		opening = thisArg instanceof XMLHttpRequest ? thisArg : null

		try {
			return target.apply(thisArg, args)
		} finally {
			opening = null
		}
	})

	// The first page waits for the order, so Roblox's own order never shows first.
	hijackFunction(XMLHttpRequest.prototype, "send", (target, thisArg, args) => {
		if (!(thisArg instanceof XMLHttpRequest) || !holding.has(thisArg)) {
			return target.apply(thisArg, args)
		}

		holding.delete(thisArg)

		if (!waiting) {
			return target.apply(thisArg, args)
		}

		held.add(() => target.apply(thisArg, args))
		clearTimeout(holdTimer)
		holdTimer = setTimeout(() => {
			waiting = false
			release()
		}, HOLD_FOR)

		return undefined
	})
}

export const friendsOrderFunctions = {
	/** Null ids with pending holds the list until the next call. Null ids without pending shows Roblox's order. */
	friendsListOrder: (userId: number, ids: number[] | null, pending: boolean) => {
		if (!Number.isSafeInteger(userId) || userId <= 0) {
			return
		}

		if (!hooked) {
			hooked = true
			hook()
		}

		const next = Array.isArray(ids)
			? ids.filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, MAX_IDS)
			: null

		owner = userId
		order = next
		waiting = !next && pending === true

		if (waiting) {
			return
		}

		if (held.size) {
			release()
		} else if (served === undefined ? order !== null : served !== order) {
			refreshList()
		}
	},
} satisfies InjectedTable
