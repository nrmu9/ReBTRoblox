import { assertNever } from "@/util/never"
import { ThumbnailState } from "@/api/enums"
import { isRecord } from "@/platform/pageInput"
import type { BatchThumbnailType, ThumbnailSize } from "@/api/endpoints/thumbnails"

// A transparent pixel stands in for a picture Roblox blocked or gave up on until the extension draws its own.
// Its address names what it stands for.

export type Framing = "body" | "head"

export type StandIn =
	| { kind: "avatar"; framing: Framing; userId: number }
	| { kind: "outfit"; outfitId: number }
	| { kind: "pending"; type: BatchThumbnailType; targetId: number; size: ThumbnailSize; format: string }

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
const MARK = "#btr-stand-in:"

// Maps the batch endpoint's kind names and the plain endpoints' paths to the batch names.
const KINDS: Record<string, string> = {
	AvatarHeadshot: "AvatarHeadShot",
	"users/avatar": "Avatar",
	"users/avatar-headshot": "AvatarHeadShot",
	"users/avatar-bust": "AvatarBust",
	"users/outfits": "Outfit",
	"groups/icons": "GroupIcon",
	"games/icons": "GameIcon",
	"places/gameicons": "PlaceIcon",
	assets: "Asset",
	"badges/icons": "BadgeIcon",
	"bundles/thumbnails": "BundleThumbnail",
	"game-passes": "GamePass",
}

/** The kinds the extension can ask for again itself. */
const ASKABLE: ReadonlySet<string> = new Set<BatchThumbnailType>([
	"AvatarHeadShot",
	"Avatar",
	"AvatarBust",
	"Outfit",
	"GroupIcon",
	"GameIcon",
	"PlaceIcon",
	"Asset",
	"BadgeIcon",
	"BundleThumbnail",
	"GamePass",
])

const isAskable = (type: string): type is BatchThumbnailType => ASKABLE.has(type)

const isSize = (size: string): size is ThumbnailSize => /^\d+x\d+$/.test(size)

const FRAMINGS: Record<string, Framing> = { Avatar: "body", AvatarHeadShot: "head", AvatarBust: "head" }

export const kindName = (kind: string): string => KINDS[kind] ?? kind

/** Only avatars and outfits, since those are built from items. */
export const blockedStandIn = (kind: string, targetId: number): StandIn | null => {
	const name = kindName(kind)
	const framing = FRAMINGS[name]

	if (framing) {
		return { kind: "avatar", framing, userId: targetId }
	}

	return name === "Outfit" ? { kind: "outfit", outfitId: targetId } : null
}

export const pendingStandIn = (
	kind: string,
	targetId: number,
	size: string,
	format: string,
): StandIn | null => {
	const type = kindName(kind)
	return isAskable(type) && isSize(size) && /^[A-Za-z]+$/.test(format)
		? { kind: "pending", type, targetId, size, format }
		: null
}

export const standInUrl = (standIn: StandIn): string => {
	switch (standIn.kind) {
		case "avatar":
			return `${PIXEL}${MARK}avatar:${standIn.framing}:${standIn.userId}`
		case "outfit":
			return `${PIXEL}${MARK}outfit:${standIn.outfitId}`
		case "pending":
			return `${PIXEL}${MARK}pending:${standIn.type}:${standIn.targetId}:${standIn.size}:${standIn.format}`
		default:
			return assertNever(standIn)
	}
}

const AVATAR = /^avatar:(body|head):(\d+)$/
const OUTFIT = /^outfit:(\d+)$/
const PENDING = /^pending:([A-Za-z]+):(\d+):(\d+x\d+):([A-Za-z]+)$/

const idOf = (text: string | undefined) => {
	const id = Number(text)
	return Number.isSafeInteger(id) && id > 0 ? id : null
}

export const readStandIn = (url: string): StandIn | null => {
	const at = url.startsWith(PIXEL) ? url.indexOf(MARK) : -1
	const rest = at < 0 ? "" : url.slice(at + MARK.length)
	let match: RegExpExecArray | null

	if ((match = AVATAR.exec(rest))) {
		const userId = idOf(match[2])
		const framing = match[1] === "head" ? "head" : "body"
		return userId ? { kind: "avatar", framing, userId } : null
	}

	if ((match = OUTFIT.exec(rest))) {
		const outfitId = idOf(match[1])
		return outfitId ? { kind: "outfit", outfitId } : null
	}

	if ((match = PENDING.exec(rest))) {
		const targetId = idOf(match[2])
		return targetId ? pendingStandIn(match[1] ?? "", targetId, match[3] ?? "", match[4] ?? "") : null
	}

	return null
}

export interface Asked {
	kind: string
	size: string
	format: string
}

// Roblox asks for a pending picture again four times over about 10 seconds.
// The extension takes over after the third pending answer.
export const PENDING_HANDOFF = 3

/**
 * Swaps blocked avatars, blocked outfits and pictures still pending after a few tries for stand-ins.
 * askedOf says what a request id asked for. pendings counts each one's pending answers.
 */
export const standInAnswers = (
	json: unknown,
	askedOf: (requestId: string) => Asked | undefined,
	pendings: Map<string, number>,
): void => {
	const data = isRecord(json) ? json["data"] : undefined

	if (!Array.isArray(data)) {
		return
	}

	for (const answer of data) {
		if (!isRecord(answer)) {
			continue
		}

		const targetId = answer["targetId"]

		if (typeof targetId !== "number" || !Number.isSafeInteger(targetId) || targetId <= 0) {
			continue
		}

		// Roblox's request ids read like 1::AvatarHeadshot:150x150:webp:regular.
		const requestId = answer["requestId"]
		const id = typeof requestId === "string" ? requestId : ""
		const parts = id.split(":")
		const asked = askedOf(id) ?? { kind: parts[2] ?? "", size: parts[3] ?? "", format: parts[4] ?? "" }
		let standIn: StandIn | null = null

		if (answer["state"] === ThumbnailState.Blocked) {
			standIn = blockedStandIn(asked.kind, targetId)
		} else if (answer["state"] === ThumbnailState.Pending) {
			const key = `${id}|${asked.kind}:${targetId}:${asked.size}`
			const count = (pendings.get(key) ?? 0) + 1
			pendings.set(key, count)

			if (count >= PENDING_HANDOFF) {
				standIn = pendingStandIn(asked.kind, targetId, asked.size, asked.format)
			}
		}

		if (standIn) {
			answer["state"] = ThumbnailState.Completed
			answer["imageUrl"] = standInUrl(standIn)
		}
	}
}
