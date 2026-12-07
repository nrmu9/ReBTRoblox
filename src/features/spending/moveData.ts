import type { SpendRecord } from "@/features/spending/data"
import { definedOnly, idOf, readTransaction, textOf } from "@/features/spending/transaction"

// Robux that left the account other than by buying, which only the balance history needs. No browser APIs.

const DAY = 24 * 60 * 60e3

interface MoveSource {
	/** Roblox's transactionType. */
	type: string
	/** Its flag in the transaction types answer. */
	has: string
	checkEvery: number
}

export const MOVE_SOURCES = {
	DevEx: { type: "DevEx", has: "HasDevEx", checkEvery: DAY },
	AdSpend: { type: "AdSpend", has: "HasAdSpend", checkEvery: DAY },
	IndividualToGroup: { type: "IndividualToGroup", has: "HasIndividualToGroup", checkEvery: DAY },
	CSAdjustment: { type: "CSAdjustment", has: "HasCSAdjustment", checkEvery: DAY },
} satisfies Record<string, MoveSource>

/** Kinds of history read only for the balance. */
export type MoveKind = keyof typeof MOVE_SOURCES
export const MOVE_KINDS = Object.keys(MOVE_SOURCES) as MoveKind[]

export const isMoveKind = (kind: string): kind is MoveKind => Object.hasOwn(MOVE_SOURCES, kind)

/** Transfers are read as earnings; the ones you sent come out of the same history. */
export type TransferKind = "CurrencyTransfer" | "RobloxSelectTransfer"

/** A record of Robux moving: where they went, or Returned when Roblox gave some back. */
export type MovedKind =
	| "DevEx"
	| "AdSpend"
	| "IndividualToGroup"
	| "CSAdjustment"
	| "CurrencyTransferSent"
	| "RobloxSelectTransferSent"
	| "Returned"

export const MOVED_LABELS: Record<MovedKind, string> = {
	DevEx: "DevEx",
	AdSpend: "Ads",
	IndividualToGroup: "Sent to communities",
	CSAdjustment: "Taken back by Roblox",
	CurrencyTransferSent: "Sent to people",
	RobloxSelectTransferSent: "Roblox Select",
	Returned: "Given back by Roblox",
}

const MOVED = new Set<string>(Object.keys(MOVED_LABELS))

export const isMovedKind = (kind: string): kind is MovedKind => MOVED.has(kind)

/** Robux that left the account, rather than came back. */
export const isMovedOut = (record: SpendRecord): boolean =>
	isMovedKind(record.kind) && record.kind !== "Returned"

/** Which kinds of these the history has at all, from Roblox's transaction types answer. */
export const parseMoveTypes = (flags: Record<string, unknown>): MoveKind[] =>
	MOVE_KINDS.filter((kind) => flags[MOVE_SOURCES[kind].has] === true)

// Roblox's receiverTargetType for a person, rather than a community.
const TARGET_USER = 1

const kindOf = (from: MoveKind | TransferKind, amount: number): MovedKind | null => {
	if (from === "CurrencyTransfer" || from === "RobloxSelectTransfer") {
		// Received transfers are earnings, read by parseEarning.
		return amount < 0 ? `${from}Sent` : null
	}

	return amount > 0 ? "Returned" : from
}

/** Robux are kept positive, as in every record; the kind says which way they went. */
export const parseMove = (
	raw: unknown,
	from: MoveKind | TransferKind,
	userId: number,
): SpendRecord | null => {
	const base = readTransaction(raw)
	const kind = base?.amount ? kindOf(from, base.amount) : null

	if (!base || !kind) {
		return null
	}

	const { id, at, amount, details, place } = base
	const sentTo = kind === "CurrencyTransferSent" && details
	// Robux given to a community name it as the agent.
	const agent = kind === "IndividualToGroup" ? base.agent : null
	const toGroup = agent?.["type"] === "Group" ? idOf(agent["id"]) : undefined
	const receiverId = sentTo ? idOf(details["receiverTargetId"]) : toGroup

	const optional = {
		itemName: sentTo ? undefined : textOf(details?.["name"]),
		creatorId: receiverId,
		creatorType: receiverId
			? sentTo && details["receiverTargetType"] === TARGET_USER
				? "User"
				: "Group"
			: undefined,
		creatorName: receiverId
			? textOf(toGroup ? agent?.["name"] : details?.["counterPartyName"])
			: undefined,
		universeId: idOf(place?.["universeId"]),
		placeId: idOf(place?.["placeId"]),
		gameName: textOf(place?.["name"]),
		transferId: sentTo ? textOf(details["transferRequestId"]) : undefined,
	}

	return {
		userId,
		id,
		kind,
		at,
		robux: Math.abs(amount),
		...definedOnly(optional),
	}
}
