import { formatNumber } from "@/core/util"

/** Characters Roblox groups thousands with, depending on your language. */
const GROUPING = /^\d{1,3}([\s.,'   ’])\d{3}(?:\1\d{3})*$/

/** Null for anything but a whole amount, such as an abbreviated "1.2K" or "Free". */
export const parseRobux = (text: string): number | null => {
	const trimmed = text.trim()

	if (!/^\d+$/.test(trimmed) && !GROUPING.test(trimmed)) {
		return null
	}

	const robux = Number(trimmed.replace(/\D/g, ""))
	return Number.isSafeInteger(robux) ? robux : null
}

export interface ShownAmount {
	robux: number
	/** Crossed out, as an old price is next to a sale price. */
	struck: boolean
}

/** The price a dialog charges is the last amount it shows that isn't crossed out. */
export const pickPrice = (amounts: readonly ShownAmount[]): number | null => {
	for (let index = amounts.length - 1; index >= 0; index--) {
		if (!amounts[index].struck) {
			return amounts[index].robux
		}
	}

	return null
}

export const formatRobux = (robux: number): string =>
	robux < 0 ? `-${formatNumber(-robux)}` : formatNumber(robux)
