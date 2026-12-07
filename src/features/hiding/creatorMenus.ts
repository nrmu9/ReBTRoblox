import { defineFeature } from "@/runtime/define"
import { users } from "@/api/cache"
import { isId } from "@/platform/pageInput"
import { profileViewer } from "@/features/profile/viewer"
import { addProfileMenuItem } from "@/features/profile/profileMenu"
import { addGroupMenuItem } from "@/features/groups/headerMenu"
import { flipHidden } from "@/features/hiding/actions"
import type { HideEntry } from "@/features/hiding/rules"
import { isListedHidden } from "@/features/hiding/store"

const label = (entry: HideEntry, whose: string) =>
	`${isListedHidden(entry) ? "Unhide" : "Hide"} ${whose} games and items`

/** Hide everything someone made, from the ... menu on their profile. */
export const profileHideMenuFeature = defineFeature({
	id: "profileHideMenu",
	settings: "general.hiding",
	pages: "profile",
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (!viewer || viewer.own) {
			return
		}

		const entry: HideEntry = { kind: "user", id: viewer.userId }

		addProfileMenuItem(
			viewer.userId,
			{
				key: "hide",
				label: () => label(entry, "their"),
				run: () => {
					void users.get(viewer.userId).then((user) => {
						flipHidden(entry, user?.displayName || user?.name || `User ${viewer.userId}`)
					})
				},
			},
			ctx.signal,
		)
	},
})

/** Hide everything a community made, from the ... menu in its header. */
export const groupHideMenuFeature = defineFeature({
	id: "groupHideMenu",
	settings: "general.hiding",
	pages: "groups",
	run(ctx) {
		const groupId = Number.parseInt(ctx.params[0] ?? "", 10)

		if (!isId(groupId)) {
			return
		}

		const entry: HideEntry = { kind: "group", id: groupId }

		addGroupMenuItem(ctx, {
			key: "hide",
			label: () => label(entry, "its"),
			// The page title is the name followed by - Roblox.
			run: () => flipHidden(entry, document.title.replace(/ - Roblox$/, "") || `Community ${groupId}`),
		})
	},
})
