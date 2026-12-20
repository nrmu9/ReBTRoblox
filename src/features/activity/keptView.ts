import { backgroundScript } from "@/platform/messaging"
import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { users } from "@/api/cache"
import { formatNumber } from "@/util"
import { openActivity } from "@/features/activity/open"
import { SETTINGS } from "@/platform/settings"
import { dateFormat } from "@/util/date"
import type { KeptProfile } from "@/features/activity/state"
import type { UserId } from "@/api/ids"

export const keptOf = async (userId: UserId): Promise<KeptProfile | null> =>
	SETTINGS.get("profile.lastSeen")
		? ((await backgroundScript.ask("activityKept", userId).catch(() => null)) ?? null)
		: null

export const savedOn = (at: number): string => dateFormat(new Date(at), "MMM D, YYYY")

/** Says the list is hidden, with a button to the saved copy when there is one. `look` is the page's own empty note. */
export const hiddenFriendsNote = async (userId: UserId, look: string) => {
	const kept = await keptOf(userId)
	const saved = kept?.friends
	const note = html`<div class="btr-hidden-friends ${look}">
		<div>Their friend list is hidden, so Roblox shows it as empty.</div>
	</div>`

	if (saved) {
		const button = html`<button type="button" class="btn-control-md">
			Show the list saved ${savedOn(saved.at)} (${formatNumber(saved.ids.length)})
		</button>`

		on(button, "click", async () => {
			const user = await users.get(userId)
			void openActivity(userId, user?.displayName ?? `User ${userId}`, () => false, {
				tab: "friends",
				savedFriends: true,
			})
		})
		note.append(button)
	}

	return note
}
