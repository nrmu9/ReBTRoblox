import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { dialog } from "@/ui/dialog"
import { getActivityEvents } from "@/features/activity/data"
import { keptOf, savedOn } from "@/features/activity/keptView"
import type { UserId } from "@/api/ids"
import { bioVersions, hasOtherBio, type BioVersion } from "@/features/activity/bioVersions"

const versionsOf = async (userId: UserId): Promise<BioVersion[]> => {
	const [events, kept] = await Promise.all([
		getActivityEvents(userId, ["profileChanged"]).catch(() => null),
		keptOf(userId),
	])
	return bioVersions(
		(events ?? []).flatMap((event) => (event.field === "description" ? [event] : [])),
		kept?.bio,
	)
}

const openBioHistory = (versions: readonly BioVersion[]) => {
	const list = html`<div class="btr-bio-history flex flex-col gap-large"></div>`

	for (const { text, at, label } of versions) {
		const version = html`<div class="flex flex-col gap-xsmall">
			<div class="text-label-small content-muted">${label} ${savedOn(at)}</div>
		</div>`

		if (text) {
			const body = html`<div class="btr-bio-version text-body-medium content-default"></div>`
			body.textContent = text
			version.append(body)
		}

		list.append(version)
	}

	dialog({ title: "Bio history", body: [list], size: "medium" })
}

/** A link to older bios, or null when none differs from `current`. Null for `current` means unknown. */
export const bioHistoryLink = async (userId: UserId, current: string | null): Promise<HTMLElement | null> => {
	const versions = await versionsOf(userId)

	if (!hasOtherBio(versions, current)) {
		return null
	}

	const link = html`<button type="button" class="btr-toggle-description btr-bio-history-link">
		History
	</button>`
	on(link, "click", () => openBioHistory(versions))
	return link
}
