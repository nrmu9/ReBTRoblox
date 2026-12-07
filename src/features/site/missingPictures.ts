import { defineFeature } from "@/runtime/define"
import { api, orNull } from "@/api"
import { thumbnails, type ThumbType } from "@/api/cache"
import type { ThumbnailFormat, ThumbnailSize } from "@/api/endpoints/thumbnails"
import { loggedInUserPromise } from "@/runtime/user"
import { storage } from "@/platform/extensionStorage"
import { blockedStandIn, readStandIn, type Framing, type StandIn } from "@/util/standIn"
import { delay } from "@/util"

// Drawn a little larger than shown, as Roblox's profile shows them up to about this size on a sharp screen.
const SIZES: Record<Framing, number> = { head: 300, body: 420 }
const KEPT_MAX = 200

// Roblox makes a picture nobody looked at in a while on demand, which can take a minute or two.
const PENDING_WAITS = [3, 5, 8, 13, 21, 34].map((seconds) => seconds * 1000)

const hash = (text: string) => {
	let value = 0x811c9dc5

	for (let i = 0; i < text.length; i++) {
		value = Math.imul(value ^ text.charCodeAt(i), 0x01000193)
	}

	return (value >>> 0).toString(36)
}

/** What the drawing shows, so one kept from before is used only while they still wear the same. */
const lookOf = async (standIn: StandIn): Promise<string | null> => {
	const json =
		standIn.kind === "avatar"
			? await orNull(api.avatar.ofUser({ userId: standIn.userId }))
			: standIn.kind === "outfit"
				? await orNull(api.avatar.outfit({ outfitId: standIn.outfitId }))
				: null

	return json ? hash(JSON.stringify(json)) : null
}

const keepDrawing = async (key: `drawnPicture:${string}`, look: string, url: string) => {
	const times = (await storage.get("drawnPictures")).drawnPictures ?? {}
	times[key] = Date.now()

	const oldest = Object.entries(times)
		.toSorted((a, b) => b[1] - a[1])
		.slice(KEPT_MAX)
		.map(([old]) => old as `drawnPicture:${string}`)

	for (const old of oldest) {
		delete times[old]
	}

	await storage.set(key, { look, url })
	await storage.set("drawnPictures", times)

	if (oldest.length) {
		await storage.remove(oldest)
	}
}

const drawn = new Map<string, Promise<string | null>>()

const drawFresh = async (standIn: Exclude<StandIn, { kind: "pending" }>): Promise<string | null> => {
	// Roblox gives item files only to someone signed in.
	if ((await loggedInUserPromise) <= 0) {
		return null
	}

	const framing: Framing = standIn.kind === "avatar" ? standIn.framing : "body"
	const size = SIZES[framing]
	const key: `drawnPicture:${string}` =
		standIn.kind === "avatar"
			? `drawnPicture:user:${standIn.userId}:${framing}:${size}`
			: `drawnPicture:outfit:${standIn.outfitId}:${size}`

	const [look, kept] = await Promise.all([lookOf(standIn), storage.get(key)])
	const before = kept[key]

	if (look && before?.look === look) {
		void storage.get("drawnPictures").then(({ drawnPictures = {} }) => {
			drawnPictures[key] = Date.now()
			return storage.set("drawnPictures", drawnPictures)
		})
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
		await keepDrawing(key, look, url)
	}

	return url
}

const draw = (standIn: Exclude<StandIn, { kind: "pending" }>): Promise<string | null> => {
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

/** Keeps asking for a picture Roblox gave up on. */
const waitOut = async (standIn: Extract<StandIn, { kind: "pending" }>): Promise<string | null> => {
	for (const wait of PENDING_WAITS) {
		await delay(wait)

		const thumb = await thumbnails.lookup({
			type: standIn.type as ThumbType,
			id: standIn.targetId,
			size: standIn.size as ThumbnailSize,
			format: capitalized(standIn.format),
		})

		if (thumb?.state === "Completed" && thumb.imageUrl) {
			return thumb.imageUrl
		}

		if (thumb && thumb.state !== "Pending") {
			break
		}
	}

	// Avatars and outfits Roblox couldn't picture are drawn from what they wear.
	const drawable = blockedStandIn(standIn.type, standIn.targetId)
	return drawable && drawable.kind !== "pending" ? draw(drawable) : null
}

const fillIn = (img: HTMLImageElement) => {
	const url = img.src
	const standIn = readStandIn(url)

	if (!standIn || img.dataset["btrStandIn"] === url) {
		return
	}

	img.dataset["btrStandIn"] = url

	void (standIn.kind === "pending" ? waitOut(standIn) : draw(standIn)).then((found) => {
		if (img.src !== url) {
			return
		}

		if (found) {
			img.src = found
			return
		}

		// Back to how Roblox shows it; the element stays, as React owns it.
		img.style.visibility = "hidden"

		if (standIn.kind !== "pending") {
			img.closest(".thumbnail-2d-container")?.classList.add("icon-blocked")
		}
	})
}

/**
 * Pictures Roblox blocked or gave up on come back as stand-ins, from the page hook and the thumbnail cache,
 * and are filled in here.
 */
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
				const target = event.target as Element | null

				if (target?.tagName === "IMG") {
					fillIn(target as HTMLImageElement)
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
