import { STORAGE } from "@/core/env"
import { html } from "@/core/html"
import { leave } from "@/core/leave"
import { getJson } from "@/core/util"
import { SETTINGS } from "@/feat/settings"
import { toastArea } from "@/feat/toasts"
import { UNFRIEND_ALERTS_KEY, type UnfriendAlert, type UnfriendAlerts } from "@/feat/activity/unfriendAlert"

// Unfriend alerts, the page half: a notice in the corner of a Roblox page
// for each person the friend log found unfriended you, shown once. It is
// taken out of storage as it is shown, so other tabs and later pages don't
// show it again, and only a tab you are looking at takes it.

/** People named in one notice; the rest are counted. */
const MOST_SHOWN = 3
const HEADSHOT_SIZE = "48x48"

const isAlert = (value: unknown): value is UnfriendAlert => {
	const alert = value as UnfriendAlert | null
	return (
		!!alert &&
		Number.isSafeInteger(alert.userId) &&
		alert.userId > 0 &&
		typeof alert.name === "string" &&
		typeof alert.displayName === "string"
	)
}

/** Roblox's own button state layer, which draws its hover and press. */
const stateLayer = () =>
	html`<div
		aria-hidden="true"
		class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
	></div>`

const loadHeadshots = async (toast: HTMLElement, userIds: number[]) => {
	const json = await getJson(
		`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userIds.join(",")}&size=${HEADSHOT_SIZE}&format=Webp&isCircular=false`,
	)

	for (const item of json?.data ?? []) {
		const img = toast.querySelector<HTMLImageElement>(`img[data-user-id="${Number(item?.targetId)}"]`)

		if (img && typeof item.imageUrl === "string" && item.imageUrl.startsWith("https://")) {
			img.src = item.imageUrl
		}
	}
}

const personRow = (alert: UnfriendAlert) => {
	const name = alert.displayName || alert.name || `User ${alert.userId}`

	const row = html`<a
		class="btr-unfriend-person relative clip group/interactable flex items-center gap-medium radius-medium padding-small"
		href="https://www.roblox.com/users/${alert.userId}/profile"
	>
		<img class="btr-unfriend-headshot radius-circle bg-shift-300" data-user-id="${alert.userId}" alt="" />
		<span class="flex flex-col btr-unfriend-names">
			<span class="text-title-medium content-emphasis text-truncate-end text-no-wrap">${name}</span>
			<span class="text-body-small content-muted text-truncate-end text-no-wrap"
				>${[alert.name && `@${alert.name}`, alert.blocked && "Blocked you"].filter(Boolean).join(" · ")}</span
			>
		</span>
	</a>`

	row.prepend(stateLayer())
	return row
}

/** Draws the notice for `alerts`. Exported so it can be shown with real people to check its look. */
export const showUnfriendToast = (alerts: UnfriendAlert[]): HTMLElement | null => {
	const shown = alerts.filter(isAlert)

	if (!shown.length) {
		return null
	}

	const toast = html`<div
		class="btr-unfriend-toast bg-surface-100 stroke-muted stroke-standard radius-large shadow-transient-high flex flex-col gap-small"
		role="status"
	>
		<div class="btr-unfriend-head flex items-center gap-small">
			<span class="text-heading-small content-emphasis"
				>${shown.length === 1 ? "Someone unfriended you" : `${shown.length} people unfriended you`}</span
			>
			<button
				type="button"
				class="btr-unfriend-close flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus padding-small radius-circle"
				aria-label="Dismiss"
			>
				<span class="icon icon-regular-x size-[var(--icon-size-medium)]"></span>
			</button>
		</div>
		<div class="btr-unfriend-list flex flex-col"></div>
	</div>`

	const list = toast.$req(".btr-unfriend-list")

	for (const alert of shown.slice(0, MOST_SHOWN)) {
		list.append(personRow(alert))
	}

	if (shown.length > MOST_SHOWN) {
		list.append(
			html`<span class="text-body-small content-muted btr-unfriend-more"
				>and ${shown.length - MOST_SHOWN} more, in your Friend Log</span
			>`,
		)
	}

	const close = toast.$req(".btr-unfriend-close")
	close.prepend(stateLayer())
	close.$on("click", () => leave(toast))

	void loadHeadshots(
		toast,
		shown.slice(0, MOST_SHOWN).map((alert) => alert.userId),
	)

	toastArea().append(toast)
	return toast
}

/** Takes the alerts waiting for `ownUserId` out of storage, or none. */
const takeAlerts = (ownUserId: number) =>
	new Promise<UnfriendAlert[]>((resolve) => {
		STORAGE.get(UNFRIEND_ALERTS_KEY, (data) => {
			const all = (data[UNFRIEND_ALERTS_KEY] as UnfriendAlerts | undefined) ?? {}
			const waiting = all[ownUserId]

			if (!Array.isArray(waiting) || !waiting.length) {
				resolve([])
				return
			}

			delete all[ownUserId]
			STORAGE.set({ [UNFRIEND_ALERTS_KEY]: all }, () => resolve(waiting))
		})
	})

export const watchUnfriendAlerts = (ownUserId: Promise<number>): void => {
	let checking = false

	const check = async () => {
		if (
			checking ||
			document.hidden ||
			!SETTINGS.get("profile.friendLog") ||
			!SETTINGS.get("profile.unfriendAlert")
		) {
			return
		}

		checking = true

		try {
			const userId = await ownUserId

			if (userId > 0) {
				showUnfriendToast(await takeAlerts(userId))
			}
		} finally {
			checking = false
		}
	}

	chrome.storage.onChanged.addListener((changes, areaName) => {
		if (areaName === "local" && changes[UNFRIEND_ALERTS_KEY]?.newValue) {
			void check()
		}
	})

	document.addEventListener("visibilitychange", () => void check())
	document.$watch("body", () => void check())
}
