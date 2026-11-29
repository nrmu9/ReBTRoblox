import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { isId } from "@/core/pageInput"
import { btrLocalStorage } from "@/core/storage"
import { getJson } from "@/core/util"
import { postWithXsrf } from "@/feat/profile/social"
import { mostPlayedTogether } from "@/feat/social/parse"

// Roblox only gives the played together insight for this ranking.
const RANKING = "profile_info_boost"
const KEPT_FOR = 6 * 60 * 60e3

interface Game {
	name: string
	rootPlaceId: number
	icon: string
}

const gameOf = async (universeId: number): Promise<Game | null> => {
	const [details, icons] = await Promise.all([
		getJson(`https://games.roblox.com/v1/games?universeIds=${universeId}`),
		getJson(
			`https://thumbnails.roblox.com/v1/games/icons?universeIds=${universeId}&size=50x50&format=Webp&isCircular=false`,
		),
	])
	const game = details?.data?.find((entry: any) => entry?.id === universeId)

	if (typeof game?.name !== "string" || !isId(game.rootPlaceId)) {
		return null
	}

	const icon = icons?.data?.find((entry: any) => entry?.targetId === universeId)?.imageUrl
	return { name: game.name, rootPlaceId: game.rootPlaceId, icon: typeof icon === "string" ? icon : "" }
}

const findGame = async (userId: number): Promise<Game | null> => {
	const key = `playedTogether-${userId}`
	const cached = btrLocalStorage.getItem<Game | false>(key)

	if (cached !== null) {
		return cached || null
	}

	const json = await postWithXsrf("https://apis.roblox.com/profile-insights-api/v1/multiProfileInsights", {
		userIds: [String(userId)],
		rankingStrategy: RANKING,
	})

	if (!json) {
		return null
	}

	const universeId = mostPlayedTogether(json, userId)
	const game = universeId ? await gameOf(universeId) : null

	// None is remembered too, so most profiles cost one request every few hours.
	if (!universeId || game) {
		btrLocalStorage.setItem(key, game ?? false, { expires: Date.now() + KEPT_FOR })
	}

	return game
}

const PILL =
	"relative clip group/interactable flex justify-center items-center gap-xsmall radius-circle stroke-none padding-left-medium padding-right-medium height-800 text-label-medium bg-shift-300 content-action-utility btr-played-together"

export const showPlayedTogether = async (userId: number, signal: AbortSignal): Promise<void> => {
	const game = await findGame(userId)

	if (!game || signal.aborted) {
		return
	}

	// The row of friend and follower counts under the name.
	watch(
		".user-profile-header > .flex-nowrap.gap-small.flex",
		(row) => {
			if (row.querySelector(".btr-played-together")) {
				return
			}

			const pill = html`<a class="${PILL}" href="/games/${game.rootPlaceId}/-" title="${game.name}">
				<div
					aria-hidden="true"
					class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)]"
				></div>
				<img class="btr-played-together-icon radius-small" alt="" hidden />
				<span class="padding-y-xsmall text-no-wrap text-truncate-end"
					>You play <span class="btr-played-together-name"></span> together most</span
				>
			</a>`

			pill.$req(".btr-played-together-name").textContent = game.name

			if (game.icon) {
				const icon = pill.$req<HTMLImageElement>("img")
				icon.src = game.icon
				icon.hidden = false
			}

			row.append(pill)
		},
		{ signal },
	)
}
