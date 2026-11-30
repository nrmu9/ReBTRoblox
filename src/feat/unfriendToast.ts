import { api, orNull } from "@/api"
import { watch } from "@/core/watch"
import { STORAGE } from "@/core/env"
import { html } from "@/core/html"
import { SETTINGS } from "@/feat/settings"
import { roundButton } from "@/ui/button"
import { stateLayer } from "@/ui/stateLayer"
import { toast as showToast } from "@/ui/toast"
import { UNFRIEND_ALERTS_KEY, type UnfriendAlert, type UnfriendAlerts } from "@/feat/activity/unfriendAlert"
import { openActivity } from "@/feat/activity/open"

// Taken out of storage as shown, and only by a visible tab, so no other tab shows it again.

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

const loadHeadshots = async (toast: HTMLElement, userIds: number[]) => {
	const thumbs = await orNull(
		api.thumbnails.of({
			kind: "users/avatar-headshot",
			ids: userIds,
			size: HEADSHOT_SIZE,
			format: "Webp",
			isCircular: false,
		}),
	)

	for (const item of thumbs ?? []) {
		const img = toast.querySelector<HTMLImageElement>(`img[data-user-id="${item.targetId}"]`)

		if (img && item.imageUrl?.startsWith("https://")) {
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

/** Exported so it can be shown with real people to check its look. */
export const showUnfriendToast = (alerts: UnfriendAlert[], ownUserId: number): HTMLElement | null => {
	const shown = alerts.filter(isAlert)

	if (!shown.length) {
		return null
	}

	const head = html`<div class="btr-unfriend-head flex items-center gap-small">
		<span class="text-heading-small content-emphasis"
			>${shown.length === 1 ? "Someone unfriended you" : `${shown.length} people unfriended you`}</span
		>
	</div>`
	const list = html`<div class="btr-unfriend-list flex flex-col"></div>`

	// The page world closes it by this class too, after an extension reload.
	const close = roundButton({
		icon: "regular-x",
		label: "Dismiss",
		className: "btr-unfriend-close",
		onClick: () => void shownToast.close(),
	})
	head.append(close)

	const shownToast = showToast({ content: [head, list], duration: null, className: "btr-unfriend-toast" })
	const toast = shownToast.element

	for (const alert of shown.slice(0, MOST_SHOWN)) {
		list.append(personRow(alert))
	}

	if (shown.length > MOST_SHOWN) {
		list.append(
			html`<span class="text-body-small content-muted btr-unfriend-more"
				>and ${shown.length - MOST_SHOWN} more, in your${" "}
				<button type="button" class="btr-unfriend-log content-link text-body-small">
					Friend Log
				</button></span
			>`,
		)

		toast.$req(".btr-unfriend-log").$on("click", () => {
			void shownToast.close()
			void openActivity(ownUserId, "You", () => false, { tab: "friends", isOwn: true })
		})
	}

	void loadHeadshots(
		toast,
		shown.slice(0, MOST_SHOWN).map((alert) => alert.userId),
	)

	return toast
}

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
				showUnfriendToast(await takeAlerts(userId), userId)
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
	watch("body", () => void check(), { once: true })
}
