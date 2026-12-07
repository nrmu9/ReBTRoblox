import { defineFeature } from "@/runtime/define"
import { openTracked } from "@/features/activity/open"
import { trackLabel } from "@/features/activity/trackMenu"
import { addGroupMenuItem } from "@/features/groups/headerMenu"

/** Keep track of this community in Activity, from the ... menu in its header. */
export const groupTrackMenuFeature = defineFeature({
	id: "groupTrackMenu",
	settings: "groups.enabled",
	pages: "groups",
	run(ctx) {
		const groupId = Number.parseInt(ctx.params[0] ?? "", 10)

		if (!Number.isSafeInteger(groupId)) {
			return
		}

		addGroupMenuItem(ctx, {
			key: "track",
			label: () => trackLabel("group", groupId),
			// The page title is the name followed by - Roblox.
			run: () =>
				openTracked(
					"group",
					groupId,
					document.title.replace(/ - Roblox$/, "") || `Community ${groupId}`,
				),
		})
	},
})
