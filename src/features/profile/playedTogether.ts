import type { UniverseId, UserId } from "@/api/ids"
import { defineFeature } from "@/runtime/define"
import { profileViewer } from "@/features/profile/viewer"
import { watch } from "@/dom/watch"
import { STATE_LAYER } from "@/ui/stateLayer"
import { html } from "@/dom/html"
import { isId } from "@/platform/pageInput"
import { btrLocalStorage } from "@/platform/localStorage"
import { api, orNull } from "@/api"
import { games, thumbnails } from "@/api/cache"
import { mostPlayedTogether } from "@/features/social/parse"
import { req } from "@/dom/query"
import { HOUR } from "@/util/time"

// Roblox only gives the played together insight for this ranking.
const RANKING = "profile_info_boost"
const KEPT_FOR = 6 * HOUR

interface Game {
	name: string
	rootPlaceId: number
	icon: string
}

const gameOf = async (universeId: UniverseId): Promise<Game | null> => {
	const [game, icon] = await Promise.all([
		games.get(universeId),
		thumbnails.lookup({ type: "GameIcon", id: universeId, size: "50x50", format: "Webp" }),
	])

	if (!game || !isId(game.rootPlaceId)) {
		return null
	}

	return { name: game.name, rootPlaceId: game.rootPlaceId, icon: icon?.imageUrl ?? "" }
}

const findGame = async (userId: UserId): Promise<Game | null> => {
	const key = `playedTogether-${userId}` as const
	const cached = btrLocalStorage.getItem(key)

	if (cached !== null) {
		return cached || null
	}

	const json = await orNull(api.profiles.insights({ userIds: [userId], rankingStrategy: RANKING }))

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

const BUTTONS_WIDTH = "--btr-header-buttons-width"

/** Beside a game being played Roblox moves its buttons down over the end of this row (css/profile.css). */
const keepClearOfButtons = (row: HTMLElement, signal: AbortSignal) => {
	const buttons = row.parentElement?.querySelector(".buttons-show-on-desktop")

	if (!buttons) {
		return
	}

	const sizes = new ResizeObserver(() => {
		row.style.setProperty(BUTTONS_WIDTH, `${buttons.getBoundingClientRect().width}px`)
	})

	sizes.observe(buttons)
	signal.addEventListener("abort", () => sizes.disconnect(), { once: true })
}

export const showPlayedTogether = async (userId: UserId, signal: AbortSignal): Promise<void> => {
	const game = await findGame(userId)

	if (!game || signal.aborted) {
		return
	}

	// The row of friend and follower counts under the name.
	watch<HTMLElement>(
		".user-profile-header > .flex-nowrap.gap-small.flex",
		(row) => {
			if (row.querySelector(".btr-played-together")) {
				return
			}

			const pill = html`<a class="${PILL}" href="/games/${game.rootPlaceId}/-" title="${game.name}">
				<div aria-hidden="true" class="${STATE_LAYER}"></div>
				<img class="btr-played-together-icon radius-small" alt="" hidden />
				<span class="padding-y-xsmall text-no-wrap text-truncate-end"
					>You play <span class="btr-played-together-name"></span> together most</span
				>
			</a>`

			req(pill, ".btr-played-together-name").textContent = game.name

			if (game.icon) {
				const icon = req(pill, "img")
				icon.src = game.icon
				icon.hidden = false
			}

			row.append(pill)
			row.classList.add("btr-played-together-row")
			keepClearOfButtons(row, signal)
		},
		{ signal },
	)
}

export const playedTogetherFeature = defineFeature({
	id: "playedTogether",
	settings: "profile.playedTogether",
	pages: "profile",
	live: false,
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (viewer && !viewer.own) {
			await showPlayedTogether(viewer.userId, ctx.signal)
		}
	},
})
