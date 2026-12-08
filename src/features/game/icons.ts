import { thumbnails, type ThumbType } from "@/api/cache"
import type { ThumbnailSize } from "@/api/endpoints/thumbnails"
import { ThumbnailState } from "@/api/enums"

export type IconKind = "asset" | "place" | "event"

const ICONS: Record<IconKind, [ThumbType, ThumbnailSize]> = {
	// The size Roblox's own product cards in the store use.
	asset: ["Asset", "150x150"],
	// The size Roblox's own event cards use.
	event: ["Asset", "384x216"],
	// The size Roblox's own game cards use.
	place: ["PlaceIcon", "256x256"],
}

/** Icons Roblox can't give never call `show`. */
export const loadIcons = async (
	kind: IconKind,
	ids: readonly number[],
	show: (id: number, url: string) => void,
	signal?: AbortSignal,
) => {
	const [type, size] = ICONS[kind]

	await Promise.all(
		[...new Set(ids)].map(async (id) => {
			const thumb = await thumbnails.lookup({ type, id, size, format: "Webp" }, { signal })

			// Blocked ones show Roblox's placeholder, as before.
			if (thumb?.imageUrl && thumb.state !== ThumbnailState.Pending && !signal?.aborted) {
				show(id, thumb.imageUrl)
			}
		}),
	)
}
