import { storage } from "@/platform/extensionStorage"
import { html } from "@/dom/html"
import { formatNumber, must } from "@/util"
import { SCAN_STATUS_KEY, type ScanStatus } from "@/features/spending/data"
import { dialog } from "@/ui/dialog"

export const robuxAmount = (robux: number): HTMLElement =>
	html`<span class="btr-spend-robux"
		><span class="icon-robux-16x16"></span
		><span class="btr-spend-robux-text">${formatNumber(robux)}</span></span
	>`

export const purchasesText = (count: number): string =>
	count === 1 ? "1 purchase" : `${formatNumber(count)} purchases`

export const salesText = (count: number): string => (count === 1 ? "1 sale" : `${formatNumber(count)} sales`)

export const payoutsText = (count: number): string =>
	count === 1 ? "1 payout" : `${formatNumber(count)} payouts`

export const monthsText = (count: number): string =>
	count === 1 ? "1 month" : `${formatNumber(count)} months`

/** How many times, as "×3". */
export const timesText = (count: number): string => `×${formatNumber(count)}`

export const LOADING = "Loading…"
export const EMPTY = "Nothing in this period"
export const CUT_OFF = "Roblox doesn't let the oldest part of your history be read"
const FIRST_READ = "Reading your transaction history. This can take a few minutes the first time"

/** A line in place of what's loading, or of what couldn't be read. */
export const statusLine = (text: string, alert = false): HTMLElement =>
	html`<p class="text-body-medium ${alert ? "content-system-alert" : "content-muted"} margin-none">
		${text}
	</p>`

export const emptyLine = (): HTMLElement =>
	html`<p class="text-body-small content-muted margin-none">${EMPTY}</p>`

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
	const [year = NaN, month] = period.split("-").map(Number)
	return month
		? new Date(year, month - 1, 1).toLocaleDateString(undefined, {
				month: short ? "short" : "long",
				year: "numeric",
			})
		: String(year)
}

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
// A first read of the history goes on for hours, and every reload rereads all of it.
const FIRST_READ_RELOAD_GAP = 30e3

export const onScanChange = (
	userId: number,
	onChange: (status: ScanStatus) => void,
	signal: AbortSignal,
): void => {
	let timer: ReturnType<typeof setTimeout> | undefined
	let latest: ScanStatus | null = null

	const stop = storage.onChanged(SCAN_STATUS_KEY, (changes) => {
		const status = changes[SCAN_STATUS_KEY]?.newValue

		if (status?.userId !== userId) {
			return
		}

		latest = status
		timer ??= setTimeout(
			() => {
				timer = undefined
				onChange(must(latest, "status"))
			},
			status.complete ? RELOAD_GAP : FIRST_READ_RELOAD_GAP,
		)
	})

	signal.addEventListener(
		"abort",
		() => {
			clearTimeout(timer)
			stop()
		},
		{ once: true },
	)
}

export const scanningText = (status: ScanStatus | null): string =>
	status?.purchases
		? `Still reading your transaction history: ${purchasesText(status.purchases)} so far`
		: FIRST_READ

export const earningsScanningText = (status: ScanStatus): string =>
	status.sales ? `Still reading your transaction history: ${salesText(status.sales)} so far` : FIRST_READ
