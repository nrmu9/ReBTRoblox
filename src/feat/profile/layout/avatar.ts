import { defineFeature } from "@/core/features/define"
import { html } from "@/core/html"
import { delay } from "@/core/util"
import { thumbnails } from "@/api/cache"
import { find } from "@/core/query"

// Roblox gives up on a 3D avatar it can't build and leaves the space empty, for some every time.
const CANVAS_WAIT = 4000

const AVATAR = ".profile-avatar-left"

export const avatarPictureFeature = defineFeature({
	id: "avatarPicture",
	settings: "profile.enabled",
	pages: "profile",
	live: false,
	run(ctx) {
		const userId = Number.parseInt(ctx.params[0] ?? "", 10)

		if (!Number.isSafeInteger(userId)) {
			return
		}

		ctx.watch(`${AVATAR} .thumbnail-3d-container`, async (container) => {
			await delay(CANVAS_WAIT)

			if (ctx.signal.aborted || !container.isConnected || find(container, "canvas")) {
				return
			}

			const url = (await thumbnails.lookup({ type: "Avatar", id: userId, size: "720x720" }))?.imageUrl

			if (url && !ctx.signal.aborted && !find(container, "canvas")) {
				const picture = html<HTMLImageElement>`<img class="btr-avatar-picture" src="${url}" alt="" />`
				container.append(picture)
				ctx.watch("canvas", () => picture.remove(), { root: container, once: true })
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
					rightClickOnAvatar =
						event.button === 2 && !!(event.target as Element | null)?.closest?.(AVATAR)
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

				if (rightClickOnAvatar || (event.target as Element | null)?.closest?.(AVATAR)) {
					event.preventDefault()
				}

				rightClickOnAvatar = false
			},
			{ capture: true },
		)
	},
})
