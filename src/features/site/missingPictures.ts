import { defineFeature } from "@/runtime/define"
import { api, orNull } from "@/api"
import { thumbnails, type ThumbType } from "@/api/cache"
import type { ThumbnailFormat, ThumbnailSize } from "@/api/endpoints/thumbnails"
import { loggedInUserPromise } from "@/runtime/user"
import { dropStoredDrawings, keepDrawn, readDrawn } from "@/features/site/drawnPictures"
import { blockedStandIn, readStandIn, type Framing, type StandIn } from "@/util/standIn"
import { delay } from "@/util"
import { rebuiltBadge } from "@/ui/rebuiltBadge"
import { SECOND } from "@/util/time"
import { ThumbnailState } from "@/api/enums"
import { toUserId } from "@/api/ids"

// A little larger than shown. Roblox's profile shows them up to about this size on a sharp screen.
const SIZES: Record<Framing, number> = { head: 300, body: 420 }
// Smaller pictures only get the hint, since a badge would cover most of them.
const BADGE_MIN = 64

type Drawable = Exclude<StandIn, { kind: "pending" }>

const HINTS: Record<Drawable["kind"], Record<"removed" | "missing", string>> = {
	avatar: {
		removed: "Roblox removed their picture. ReBTRoblox rebuilt it from what they're wearing",
		missing: "Roblox couldn't make their picture. ReBTRoblox rebuilt it from what they're wearing",
	},
	outfit: {
		removed: "Roblox removed this outfit's picture. ReBTRoblox rebuilt it from the outfit's items",
		missing: "Roblox has no picture of this outfit. ReBTRoblox rebuilt it from the outfit's items",
	},
}

// Roblox makes a picture nobody looked at in a while on demand, which can take a minute or two.
const PENDING_WAITS = [3, 5, 8, 13, 21, 34].map((seconds) => seconds * SECOND)

const hash = (text: string) => {
	let value = 0x811c9dc5

	for (let i = 0; i < text.length; i++) {
		value = Math.imul(value ^ text.charCodeAt(i), 0x01000193)
	}

	return (value >>> 0).toString(36)
}

/** What the drawing shows, so one kept from before is used only while they still wear the same. */
const lookOf = async (standIn: StandIn): Promise<string | null> => {
	// StandIn comes from a file inject.js shares, which stays clear of ids.ts.
	const json =
		standIn.kind === "avatar"
			? await orNull(api.avatar.ofUser({ userId: toUserId(standIn.userId) }))
			: standIn.kind === "outfit"
				? await orNull(api.avatar.outfit({ outfitId: standIn.outfitId }))
				: null

	return json ? hash(JSON.stringify(json)) : null
}

const drawn = new Map<string, Promise<string | null>>()
let oldDrawingsDropped = false

const drawFresh = async (standIn: Drawable): Promise<string | null> => {
	// Roblox gives item files only to someone signed in.
	if ((await loggedInUserPromise) <= 0) {
		return null
	}

	const framing: Framing = standIn.kind === "avatar" ? standIn.framing : "body"
	const size = SIZES[framing]
	const key =
		standIn.kind === "avatar"
			? `user:${standIn.userId}:${framing}:${size}`
			: `outfit:${standIn.outfitId}:${size}`

	if (!oldDrawingsDropped) {
		oldDrawingsDropped = true
		void dropStoredDrawings()
	}

	const [look, before] = await Promise.all([lookOf(standIn), readDrawn(key)])

	if (look && before?.look === look) {
		return before.url
	}

	const { renderStill } = await import("@/features/avatar/outfitRender")
	const url = await renderStill(
		standIn.kind === "avatar"
			? { type: "Player", id: standIn.userId }
			: { type: "Outfit", id: standIn.outfitId },
		framing,
		size,
	)

	if (url && look) {
		await keepDrawn(key, look, url)
	}

	return url
}

const draw = (standIn: Drawable): Promise<string | null> => {
	const key =
		standIn.kind === "avatar" ? `${standIn.framing}:${standIn.userId}` : `outfit:${standIn.outfitId}`
	let drawing = drawn.get(key)

	if (!drawing) {
		drawing = drawFresh(standIn)
		drawn.set(key, drawing)
		void drawing.then((url) => url || drawn.delete(key))
	}

	return drawing
}

const capitalized = (format: string) =>
	(format.charAt(0).toUpperCase() + format.slice(1).toLowerCase()) as ThumbnailFormat

interface Found {
	url: string
	/** Set when it's our drawing. */
	hint?: string
}

const drawnFound = async (standIn: Drawable, reason: "removed" | "missing"): Promise<Found | null> => {
	const url = await draw(standIn)
	return url ? { url, hint: HINTS[standIn.kind][reason] } : null
}

/** Keeps asking for a picture Roblox gave up on. */
const waitOut = async (standIn: Extract<StandIn, { kind: "pending" }>): Promise<Found | null> => {
	for (const wait of PENDING_WAITS) {
		await delay(wait)

		const thumb = await thumbnails.lookup({
			type: standIn.type as ThumbType,
			id: standIn.targetId,
			size: standIn.size as ThumbnailSize,
			format: capitalized(standIn.format),
		})

		if (thumb?.state === ThumbnailState.Completed && thumb.imageUrl) {
			return { url: thumb.imageUrl }
		}

		if (thumb && thumb.state !== ThumbnailState.Pending) {
			break
		}
	}

	// Avatars and outfits Roblox couldn't picture are drawn from what they wear.
	const drawable = blockedStandIn(standIn.type, standIn.targetId)
	return drawable && drawable.kind !== "pending" ? drawnFound(drawable, "missing") : null
}

const badges = new WeakMap<HTMLImageElement, { url: string; badge: HTMLElement | null; hint: string }>()

const markRebuilt = (img: HTMLImageElement, hint: string) => {
	let host = img.parentElement
	let outer = false

	// The profile's full-body picture sits in a span only a line tall.
	if (host && getComputedStyle(host).display === "inline") {
		host = host.parentElement
		outer = true
	}

	const badge = host && host.getBoundingClientRect().width >= BADGE_MIN ? rebuiltBadge(hint) : null

	if (host && badge) {
		// Roblox keeps that holder when it swaps the picture out, badge and all.
		if (outer) {
			badge.classList.add("btr-rebuilt-outer")
			host.querySelectorAll(":scope > .btr-rebuilt-outer").forEach((old) => old.remove())
		}

		const style = getComputedStyle(host)

		if (style.position === "static") {
			host.classList.add("btr-rebuilt-host")
		}

		// A round picture would cut off a corner badge, and Roblox puts the online dot there.
		if (style.borderRadius === "50%") {
			badge.classList.add("btr-rebuilt-round")
		}

		host.append(badge)
	}

	img.title = hint
	badges.set(img, { url: img.src, badge, hint })
}

/** Roblox reuses an image for someone else, whose picture isn't ours. */
const unmark = (img: HTMLImageElement) => {
	const marked = badges.get(img)

	if (marked && marked.url !== img.src) {
		marked.badge?.remove()
		if (img.title === marked.hint) {
			img.removeAttribute("title")
		}
		badges.delete(img)
	}
}

const fillIn = (img: HTMLImageElement) => {
	unmark(img)

	const url = img.src
	const standIn = readStandIn(url)

	if (!standIn || img.dataset["btrStandIn"] === url) {
		return
	}

	img.dataset["btrStandIn"] = url

	void (standIn.kind === "pending" ? waitOut(standIn) : drawnFound(standIn, "removed")).then((found) => {
		if (img.src !== url) {
			return
		}

		if (found) {
			img.src = found.url
			if (found.hint) {
				markRebuilt(img, found.hint)
			}
			return
		}

		// Back to how Roblox shows it. The element stays because React owns it.
		img.style.visibility = "hidden"

		if (standIn.kind !== "pending") {
			img.closest(".thumbnail-2d-container")?.classList.add("icon-blocked")
		}
	})
}

/** Pictures Roblox blocked or gave up on arrive as stand-ins from the page hook and the thumbnail cache. */
export const missingPicturesFeature = defineFeature({
	id: "missingPictures",
	pages: "www",
	page: { name: "missingPictures", eager: true },
	// The page hook stays once installed.
	live: false,
	run(ctx) {
		thumbnails.useStandIns(true)

		// Load doesn't bubble, but it does pass the document on the way down, wherever the image is.
		ctx.on(
			document,
			"load",
			(event) => {
				if (event.target instanceof HTMLImageElement) {
					fillIn(event.target)
				}
			},
			{ capture: true },
		)

		// Ones that loaded before this listened.
		const images = document.images
		for (let i = 0; i < images.length; i++) {
			const img = images[i]
			if (img) {
				fillIn(img)
			}
		}
	},
})
