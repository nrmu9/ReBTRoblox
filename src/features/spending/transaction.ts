import { isRecord } from "@/api/check"

// What every kind of history entry has. No browser APIs here, so it can be unit tested on its own.

export { isRecord }

export const idOf = (value: unknown): number | undefined => {
	const id = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value
	return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : undefined
}

export const textOf = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() ? value : undefined

export interface BaseTransaction {
	id: string
	at: number
	/** Signed: negative for Robux going out. */
	amount: number
	agent: Record<string, unknown> | null
	details: Record<string, unknown> | null
	place: Record<string, unknown> | null
}

/** Null without an id, a time or a finite amount. */
export const readTransaction = (raw: unknown): BaseTransaction | null => {
	if (!isRecord(raw) || !isRecord(raw["currency"])) {
		return null
	}

	const id = textOf(raw["purchaseToken"]) ?? textOf(raw["idHash"])
	const at = typeof raw["created"] === "string" ? Date.parse(raw["created"]) : Number.NaN
	const amount = raw["currency"]["amount"]

	if (!id || !Number.isFinite(at) || typeof amount !== "number" || !Number.isFinite(amount)) {
		return null
	}

	const details = isRecord(raw["details"]) ? raw["details"] : null

	return {
		id,
		at,
		amount,
		agent: isRecord(raw["agent"]) ? raw["agent"] : null,
		details,
		place: details && isRecord(details["place"]) ? details["place"] : null,
	}
}

export const definedOnly = <V>(values: Record<string, V>) =>
	Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))
