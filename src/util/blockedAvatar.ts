// A see-through pixel standing in for an avatar picture Roblox blocked, naming whose it is, until ours is drawn.

export type BlockedFraming = "body" | "head"

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
const MARK = "#btr-blocked-avatar:"
const PATTERN = /#btr-blocked-avatar:(body|head):(\d+)$/

/** Roblox's user picture kinds, by the batch endpoint's names and the paths of the plain ones. */
const FRAMINGS: Record<string, BlockedFraming> = {
	Avatar: "body",
	AvatarHeadShot: "head",
	AvatarHeadshot: "head",
	AvatarBust: "head",
	"users/avatar": "body",
	"users/avatar-headshot": "head",
	"users/avatar-bust": "head",
}

export const framingOf = (kind: string): BlockedFraming | null => FRAMINGS[kind] ?? null

export const blockedAvatarUrl = (framing: BlockedFraming, userId: number): string =>
	`${PIXEL}${MARK}${framing}:${userId}`

export const readBlockedAvatarUrl = (url: string): { framing: BlockedFraming; userId: number } | null => {
	const match = url.startsWith(PIXEL) ? PATTERN.exec(url) : null
	const userId = Number(match?.[2])
	return match && Number.isSafeInteger(userId) && userId > 0
		? { framing: match[1] as BlockedFraming, userId }
		: null
}

interface Answer {
	requestId?: unknown
	targetId?: unknown
	state?: unknown
	imageUrl?: unknown
}

/** Turns the blocked user pictures in a thumbnails answer into stand-ins; kindOf says what a request id asked for. */
export const standInBlocked = (json: unknown, kindOf: (requestId: string) => string | undefined): void => {
	const data = (json as { data?: unknown } | null)?.data

	if (!Array.isArray(data)) {
		return
	}

	for (const answer of data as (Answer | null)[]) {
		const userId = answer?.targetId

		if (answer?.state !== "Blocked" || typeof userId !== "number" || !Number.isSafeInteger(userId)) {
			continue
		}

		// Roblox's request ids read like 1::AvatarHeadshot:150x150:webp:regular.
		const id = typeof answer.requestId === "string" ? answer.requestId : ""
		const framing = framingOf(kindOf(id) ?? id.split(":")[2] ?? "")

		if (framing) {
			answer.state = "Completed"
			answer.imageUrl = blockedAvatarUrl(framing, userId)
		}
	}
}
