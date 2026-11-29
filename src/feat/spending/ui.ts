import { html } from "@/core/html"
import { formatNumber } from "@/core/util"
import { SCAN_STATUS_KEY, type ScanStatus } from "@/feat/spending/data"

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

/** Roblox's own button state layer, which draws its hover and press. */
export const stateLayer = (): HTMLElement =>
	html`<div
		aria-hidden="true"
		class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
	></div>`

export interface Dialog {
	body: HTMLElement
	close(): void
}

export const openDialog = (title: string, onClose?: () => void): Dialog => {
	const overlay = html`<div
		class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop"
		data-state="open"
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="btr-spend-dialog-title"
			class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-spend-dialog"
			data-size="Medium"
			tabindex="-1"
		>
			<div class="absolute foundation-web-dialog-close-container">
				<button
					type="button"
					class="foundation-web-close-affordance flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus bg-over-media-100 padding-small radius-circle btr-spend-dialog-close"
					aria-label="Close"
				>
					<span class="icon icon-regular-x size-[var(--icon-size-medium)]"></span>
				</button>
			</div>
			<div class="padding-x-xlarge padding-top-xlarge padding-bottom-xlarge flex flex-col gap-medium">
				<h2 id="btr-spend-dialog-title" class="text-heading-small margin-none">${title}</h2>
				<div class="btr-spend-dialog-body flex flex-col gap-medium"></div>
			</div>
		</div>
	</div>`

	const closeButton = overlay.$req(".btr-spend-dialog-close")
	closeButton.prepend(stateLayer())

	const onKey = (ev: KeyboardEvent) => {
		if (ev.key === "Escape") {
			ev.stopPropagation()
			close()
		}
	}

	const close = () => {
		document.removeEventListener("keydown", onKey, true)
		overlay.remove()
		onClose?.()
	}

	closeButton.$on("click", close)
	overlay.$on("mousedown", (ev: MouseEvent) => {
		if (ev.target === overlay) {
			close()
		}
	})
	document.addEventListener("keydown", onKey, true)
	document.body.append(overlay)
	overlay.$req<HTMLElement>("[role=dialog]").focus()

	return { body: overlay.$req(".btr-spend-dialog-body"), close }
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
