import { defineFeature, type FeatureContext } from "@/runtime/define"
import { fillAbout } from "@/features/profile/layout/about"
import { initPlayerBadges } from "@/features/profile/layout/badges"
import { initFavorites } from "@/features/profile/layout/favorites"
import { initGames } from "@/features/profile/layout/games"
import { initGroups } from "@/features/profile/layout/groups"
import { moveRobloxParts } from "@/features/profile/layout/robloxParts"
import { layoutTemplate } from "@/features/profile/layout/template"
import type { Layout } from "@/features/profile/layout/types"
import { requestProfileData } from "@/features/profile/profileData"
import { api, orNull } from "@/api"
import { find } from "@/dom/query"
import { toUserId } from "@/api/ids"

const PUBLIC_GAMES = 50

const markBody = async (ctx: FeatureContext, classic: boolean) => {
	const body = await ctx.waitFor("body")

	if (!body) {
		return
	}

	body.classList.add("btr-profile")
	body.classList.toggle("btr-profile-classic", classic)

	ctx.signal.addEventListener(
		"abort",
		() => {
			body.classList.remove("btr-profile", "btr-profile-classic")
			delete body.dataset["btrBlocked"]
		},
		{ once: true },
	)
}

/** One section failing leaves the others drawn. */
const section = (ctx: FeatureContext, fill: () => unknown) => {
	try {
		const result = fill()

		if (result instanceof Promise) {
			result.catch((error: unknown) => ctx.log.error(error))
		}
	} catch (error) {
		ctx.log.error(error)
	}
}

/** ReBTRoblox's profile layout, put after Roblox's own once it has drawn. */
export const profileLayoutFeature = defineFeature({
	id: "profileLayout",
	pages: "profile",
	page: { name: "profile", eager: true },
	live: false,
	async run(ctx) {
		const profileId = ctx.params[0] ?? ""
		const userId = toUserId(Number.parseInt(profileId, 10))
		const classic = ctx.settings.isOn("profile.classicLayout")

		void markBody(ctx, classic)

		const platform = await ctx.waitFor<HTMLElement>(".profile-platform-container")

		if (!platform || !(await ctx.waitFor(">*", { root: platform }))) {
			return
		}

		const root = layoutTemplate(userId)
		const layout: Layout = { ctx, userId, profileId, root, platform, classic }

		if (!classic) {
			find(root, ".placeholder-avatar")?.remove()
		}

		requestProfileData(profileId)
		moveRobloxParts(layout)

		const games = orNull(api.games.ofUser({ userId, limit: PUBLIC_GAMES, cursor: "" })).then(
			(page) => page?.items ?? null,
		)

		section(ctx, () => fillAbout(layout, games))
		section(ctx, () => initPlayerBadges(layout))
		section(ctx, () => initGroups(layout))
		section(ctx, () => initGames(layout, games))
		section(ctx, () => initFavorites(layout))

		platform.after(root)
	},
})
