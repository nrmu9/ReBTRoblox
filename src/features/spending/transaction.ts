import { isRecord } from "@/api/check"
import type { TransactionRecord } from "@/api/endpoints/transactions"

// Fields every kind of history entry has. No browser APIs here, so it can be unit tested.

export { isRecord }

export const textOf = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() ? value : undefined

type Details = NonNullable<TransactionRecord["details"]>

export interface BaseTransaction {
	id: string
	at: number
	/** Signed: negative for Robux going out. */
	amount: number
	agent: NonNullable<TransactionRecord["agent"]> | null
	details: Details | null
	place: NonNullable<Details["place"]> | null
}

export const readTransaction = (raw: TransactionRecord): BaseTransaction | null => {
	const id = textOf(raw.purchaseToken) ?? textOf(raw.idHash)
	const at = raw.created === undefined ? Number.NaN : Date.parse(raw.created)
	const amount = raw.currency?.amount

	if (!id || !Number.isFinite(at) || amount === undefined) {
		return null
	}

	const details = raw.details ?? null

	return {
		id,
		at,
		amount,
		agent: raw.agent ?? null,
		details,
		place: details?.place ?? null,
	}
}

export const definedOnly = <V>(values: Record<string, V>) =>
	Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))
