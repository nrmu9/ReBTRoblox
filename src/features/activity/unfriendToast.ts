import { thumbnails } from "@/api/cache"
import { html } from "@/dom/html"
import { roundButton } from "@/ui/button"
import { stateLayer } from "@/ui/stateLayer"
import { toast as showToast } from "@/ui/toast"
import type { UnfriendAlert } from "@/features/activity/unfriendAlert"
import { openActivity } from "@/features/activity/open"
import { find, req } from "@/dom/query"
import { on } from "@/dom/events"
import type { UserId } from "@/api/ids"
import { isId, isRecord } from "@/api/check"

/** People named in one notice; the rest are counted. */
const MOST_SHOWN = 3
const HEADSHOT_SIZE = "48x48"

const isAlert = (value: unknown): value is UnfriendAlert =>
	isRecord(value) &&
	isId(value["userId"]) &&
	typeof value["name"] === "string" &&
	typeof value["displayName"] === "string"

const loadHeadshots = async (toast: HTMLElement, userIds: UserId[]) => {
	const urls = await thumbnails.getMany("AvatarHeadShot", userIds, HEADSHOT_SIZE, {
		format: "Webp",
		placeholders: true,
	})

	for (const [id, url] of urls) {
		const img = find(toast, `img[data-user-id="${id}"]`)

		if (img && url.startsWith("https://")) {
			img.src = url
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
export const showUnfriendToast = (alerts: UnfriendAlert[], ownUserId: UserId): HTMLElement | null => {
	const shown = alerts.filter(isAlert)

	if (!shown.length) {
		return null
	}

	const head = html`<div class="btr-unfriend-head flex items-center gap-small">
		<span class="text-heading-small content-emphasis"
			>${shown.length === 1 ? "You lost a friend" : `You lost ${shown.length} friends`}</span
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

		on(req(toast, ".btr-unfriend-log"), "click", () => {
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
