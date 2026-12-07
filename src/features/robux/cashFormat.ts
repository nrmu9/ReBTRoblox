import type { CurrencyInfo } from "@/features/robux/robuxToCash"

const formats = new Map<string, Intl.NumberFormat>()

const formatFor = (currency: CurrencyInfo, fractions: number): Intl.NumberFormat => {
	const code = currency.name && currency.name !== "None" ? currency.name : ""
	const key = `${code}:${fractions}`
	let format = formats.get(key)

	if (!format) {
		const digits = { minimumFractionDigits: fractions, maximumFractionDigits: fractions }

		try {
			format = new Intl.NumberFormat(
				undefined,
				code ? { ...digits, style: "currency", currency: code } : digits,
			)
		} catch {
			format = new Intl.NumberFormat(undefined, digits)
		}

		formats.set(key, format)
	}

	return format
}

/** A cash amount in the browser's language, so each reader sees their own currency style. */
export const formatCash = (cash: number, currency: CurrencyInfo): string => {
	const format = formatFor(currency, currency.numFractions ?? 2)
	const text = format.format(cash)

	return format.resolvedOptions().style === "currency" ? text : `${currency.symbol}${text}`
}
