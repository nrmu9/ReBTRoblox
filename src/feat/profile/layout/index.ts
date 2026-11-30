import { defineFeature, type FeatureContext } from "@/core/features/define"
import { fillAbout } from "@/feat/profile/layout/about"
import { initPlayerBadges } from "@/feat/profile/layout/badges"
import { initFavorites } from "@/feat/profile/layout/favorites"
import { initGames } from "@/feat/profile/layout/games"
import { initGroups } from "@/feat/profile/layout/groups"
import { moveRobloxParts } from "@/feat/profile/layout/robloxParts"
import { layoutTemplate } from "@/feat/profile/layout/template"
import type { Layout } from "@/feat/profile/layout/types"
import { requestProfileData } from "@/feat/profile/profileData"
import { RobloxApi } from "@/rbx/RobloxApi"
import { find } from "@/core/query"

const PUBLIC_GAMES = 50

const markBody = async (ctx: FeatureContext, classic: boolean) => {
	const body = await ctx.waitFor<HTMLElement>("body")

	if (!body) {
		return
	}

	body.classList.add("btr-profile")
	body.classList.toggle("btr-profile-classic", classic)

	ctx.signal.addEventListener(
		"abort",
		() => {
			body.classList.remove("btr-profile", "btr-profile-classic")
			delete body.dataset.btrBlocked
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
		const userId = Number.parseInt(profileId, 10)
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

		const games = RobloxApi.games.getUserGames(userId, PUBLIC_GAMES)

		section(ctx, () => fillAbout(layout, games))
		section(ctx, () => initPlayerBadges(layout))
		section(ctx, () => initGroups(layout))
		section(ctx, () => initGames(layout, games))
		section(ctx, () => initFavorites(layout))

		platform.after(root)
	},
})
