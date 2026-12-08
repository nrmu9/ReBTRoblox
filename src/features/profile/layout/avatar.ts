import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { delay } from "@/util"
import { thumbnails } from "@/api/cache"
import { closestTo, find } from "@/dom/query"
import { loggedInUserPromise } from "@/runtime/user"
import { rebuiltBadge } from "@/ui/rebuiltBadge"
import { ThumbnailState } from "@/api/enums"
import { toUserId, type UserId } from "@/api/ids"

// Roblox gives up on a 3D avatar it can't build and leaves the space empty, for some every time.
const CANVAS_WAIT = 4000

const AVATAR = ".profile-avatar-left"

// One at a time. Roblox swaps the container when switching between 2D and 3D, and browsers cap WebGL contexts.
let shownAvatar: AbortController | null = null

/** Roblox blocked their avatar and its 3D view. Ours is built from what they wear and lasts as long as standsFor stays. */
const showOwnAvatar = async (container: Element, standsFor: Element, userId: UserId, signal: AbortSignal) => {
	if ((await loggedInUserPromise) <= 0) {
		return
	}

	shownAvatar?.abort()
	const own = (shownAvatar = new AbortController())
	signal.addEventListener("abort", () => own.abort(), { once: true })

	const stage = html`<div
		class="btr-avatar-stage"
		tabindex="0"
		role="application"
		aria-roledescription="3D view"
		aria-label="Avatar"
	></div>`
	stage.append(rebuiltBadge("Roblox removed their avatar. ReBTRoblox rebuilt it from what they're wearing"))
	container.append(stage)

	// Switching to 2D keeps the container and swaps what's in it.
	const observer = new MutationObserver(() => {
		if (!standsFor.isConnected) {
			own.abort()
		}
	})
	observer.observe(container.closest(AVATAR) ?? document.body, { childList: true, subtree: true })

	own.signal.addEventListener(
		"abort",
		() => {
			observer.disconnect()
			stage.remove()
		},
		{ once: true },
	)

	const { showOutfitStage } = await import("@/features/avatar/outfitRender")
	const shown = await showOutfitStage(
		stage,
		{ type: "Player", id: userId },
		own.signal,
		() => own.abort(),
		{
			bare: true,
		},
	)

	if (!shown) {
		own.abort()
	}
}

export const avatarPictureFeature = defineFeature({
	id: "avatarPicture",
	settings: "profile.enabled",
	pages: "profile",
	live: false,
	run(ctx) {
		const userId = toUserId(Number.parseInt(ctx.params[0] ?? "", 10))

		if (!Number.isSafeInteger(userId)) {
			return
		}

		ctx.watch(`${AVATAR} .thumbnail-3d-container`, async (container) => {
			await delay(CANVAS_WAIT)

			if (ctx.signal.aborted || !container.isConnected || find(container, "canvas")) {
				return
			}

			const thumb = await thumbnails.lookup({ type: "Avatar", id: userId, size: "720x720" })

			if (thumb?.state === ThumbnailState.Blocked) {
				if (
					ctx.settings.get("general.missingPictures") &&
					!ctx.signal.aborted &&
					!find(container, "canvas")
				) {
					await showOwnAvatar(container, container, userId, ctx.signal)
				}
				return
			}

			const url = thumb?.imageUrl

			if (url && !ctx.signal.aborted && !find(container, "canvas")) {
				const picture = html<HTMLImageElement>`<img class="btr-avatar-picture" src="${url}" alt="" />`
				container.append(picture)
				ctx.watch("canvas", () => picture.remove(), { root: container, once: true })
			}
		})

		// For a blocked avatar, Roblox's 3D view never gets past its spinner.
		ctx.watch(`${AVATAR} .avatar-thumbnail-container > .thumbnail-loader`, async (loader) => {
			await delay(CANVAS_WAIT)
			const holder = loader.parentElement

			if (
				ctx.signal.aborted ||
				!loader.isConnected ||
				!holder ||
				!ctx.settings.get("general.missingPictures")
			) {
				return
			}

			const thumb = await thumbnails.lookup({ type: "Avatar", id: userId, size: "720x720" })

			if (thumb?.state === ThumbnailState.Blocked && loader.isConnected && !ctx.signal.aborted) {
				await showOwnAvatar(holder, loader, userId, ctx.signal)
			}
		})
	},
})

// The browser opens its menu where the right button comes up, which can be off the avatar.
export const avatarMenuFeature = defineFeature({
	id: "avatarMenu",
	settings: "profile.enabled",
	pages: "profile",
	live: false,
	run(ctx) {
		if (!Number.isSafeInteger(Number.parseInt(ctx.params[0] ?? "", 10))) {
			return
		}

		let rightClickOnAvatar = false

		ctx.on(
			document,
			// Pointer, not mouse, as the viewer cancels the pointer event, which stops the mouse one.
			"pointerdown",
			(event) => {
				// In About, the avatar's events are copied to where Roblox put it, which look like its own.
				if (event.isTrusted) {
					rightClickOnAvatar = event.button === 2 && !!closestTo(event.target, AVATAR)
				}
			},
			{ capture: true },
		)

		ctx.on(
			document,
			"contextmenu",
			(event) => {
				if (!event.isTrusted) {
					return
				}

				if (rightClickOnAvatar || closestTo(event.target, AVATAR)) {
					event.preventDefault()
				}

				rightClickOnAvatar = false
			},
			{ capture: true },
		)
	},
})
