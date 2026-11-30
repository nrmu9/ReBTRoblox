import { html } from "@/core/html"
import { formatNumber } from "@/core/util"
import { SCAN_STATUS_KEY, type ScanStatus } from "@/feat/spending/data"
import { dialog } from "@/ui/dialog"
import { stateLayer as uiStateLayer } from "@/ui/stateLayer"

export const robuxAmount = (robux: number): HTMLElement =>
	html`<span class="btr-spend-robux"
		><span class="icon-robux-16x16"></span
		><span class="btr-spend-robux-text">${formatNumber(robux)}</span></span
	>`

export const purchasesText = (count: number): string =>
	count === 1 ? "1 purchase" : `${formatNumber(count)} purchases`

export const salesText = (count: number): string => (count === 1 ? "1 sale" : `${formatNumber(count)} sales`)

export const formatMoney = (amount: number, currency: string): string => {
	try {
		return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount)
	} catch {
		// A currency code the browser doesn't know: the number and the code.
		return `${amount.toFixed(2)} ${currency}`
	}
}

export const formatDay = (at: number): string =>
	new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })

/** "March 2025" for "2025-03", or the year itself for "2025". */
export const formatPeriod = (period: string, short = false): string => {
	const [year, month] = period.split("-").map(Number)
	return month
		? new Date(year, month - 1, 1).toLocaleDateString(undefined, {
				month: short ? "short" : "long",
				year: "numeric",
			})
		: String(year)
}

/** @deprecated use stateLayer from @/ui/stateLayer */
export const stateLayer = uiStateLayer

export interface Dialog {
	body: HTMLElement
	close(): void
}

export const openDialog = (title: string, onClose?: () => void): Dialog => {
	const shown = dialog({
		title,
		size: "medium",
		className: "btr-spend-dialog",
		...(onClose && { onClose }),
	})

	shown.body.classList.add("btr-spend-dialog-body")
	return { body: shown.body, close: () => void shown.close() }
}

// The status changes every few seconds while scanning; pages reload at most this often.
const RELOAD_GAP = 3e3

export const onScanChange = (
	userId: number,
	onChange: (status: ScanStatus) => void,
	signal: AbortSignal,
): void => {
	let timer: ReturnType<typeof setTimeout> | undefined
	let latest: ScanStatus | null = null

	const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		const status = changes[SCAN_STATUS_KEY]?.newValue as ScanStatus | undefined

		if (area !== "local" || status?.userId !== userId) {
			return
		}

		latest = status
		timer ??= setTimeout(() => {
			timer = undefined
			onChange(latest!)
		}, RELOAD_GAP)
	}

	chrome.storage.onChanged.addListener(listener)
	signal.addEventListener(
		"abort",
		() => {
			clearTimeout(timer)
			chrome.storage.onChanged.removeListener(listener)
		},
		{ once: true },
	)
}

export const scanningText = (status: ScanStatus): string =>
	status.purchases
		? `Still reading your transaction history: ${purchasesText(status.purchases)} so far`
		: "Reading your transaction history. This can take a few minutes the first time"

export const earningsScanningText = (status: ScanStatus): string =>
	status.sales
		? `Still reading your transaction history: ${salesText(status.sales)} so far`
		: "Reading your transaction history. This can take a few minutes the first time"
