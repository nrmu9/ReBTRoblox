import { defineFeature } from "@/runtime/define"
import { thumbnails } from "@/api/cache"
import { loggedInUserPromise } from "@/runtime/user"
import { readBlockedAvatarUrl, type BlockedFraming } from "@/util/blockedAvatar"

// Drawn a little larger than shown, as Roblox's profile shows them up to about this size on a sharp screen.
const SIZES: Record<BlockedFraming, number> = { head: 300, body: 420 }

const draw = async (framing: BlockedFraming, userId: number): Promise<string | null> => {
	// Roblox gives item files only to someone signed in.
	if ((await loggedInUserPromise) <= 0) {
		return null
	}

	const { renderStill } = await import("@/features/avatar/outfitRender")
	return renderStill({ type: "Player", id: userId }, framing, SIZES[framing])
}

const drawOver = (img: HTMLImageElement) => {
	const standIn = img.src
	const found = readBlockedAvatarUrl(standIn)

	if (!found || img.dataset["btrBlockedAvatar"] === standIn) {
		return
	}

	img.dataset["btrBlockedAvatar"] = standIn

	void draw(found.framing, found.userId).then((url) => {
		if (img.src !== standIn) {
			return
		}

		if (url) {
			img.src = url
		} else {
			// Back to how Roblox shows a blocked one; the element stays, as React owns it.
			img.style.visibility = "hidden"
			img.closest(".thumbnail-2d-container")?.classList.add("icon-blocked")
		}
	})
}

/** Avatar pictures Roblox blocked come back as stand-ins, from the page hook and the thumbnail cache, and get drawn over here. */
export const blockedAvatarsFeature = defineFeature({
	id: "blockedAvatars",
	pages: "www",
	page: { name: "blockedAvatars", eager: true },
	// The page hook stays once installed.
	live: false,
	run(ctx) {
		thumbnails.drawBlockedAvatars(true)

		// Load doesn't bubble, but it does pass the document on the way down, wherever the image is.
		ctx.on(
			document,
			"load",
			(event) => {
				const target = event.target as Element | null

				if (target?.tagName === "IMG") {
					drawOver(target as HTMLImageElement)
				}
			},
			{ capture: true },
		)

		// Ones that loaded before this listened.
		const images = document.images
		for (let i = 0; i < images.length; i++) {
			const img = images[i]
			if (img) {
				drawOver(img)
			}
		}
	},
})
