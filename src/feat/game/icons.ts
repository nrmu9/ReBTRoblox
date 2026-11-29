import { api, orNull } from "@/api"
import type { ThumbnailKind, ThumbnailSize } from "@/api/endpoints/thumbnails"
import { delay } from "@/core/util"
import { BATCH, chunks } from "@/rbx/requests"

// Roblox may still be making icons nobody looked at in a while, so they are asked again.

export type IconKind = "asset" | "place" | "event"

const ICONS: Record<IconKind, [ThumbnailKind, ThumbnailSize]> = {
	// The size Roblox's own product cards in the store use.
	asset: ["assets", "150x150"],
	// The size Roblox's own event cards use.
	event: ["assets", "384x216"],
	// The size Roblox's own game cards use.
	place: ["places/gameicons", "256x256"],
}

/** How many times icons still being made are asked for again, and how long apart. */
const PENDING_TRIES = 4
const PENDING_WAIT = 1500

const found = new Map<string, string>()

/** Icons Roblox can't give never call `show`. */
export const loadIcons = async (
	kind: IconKind,
	ids: readonly number[],
	show: (id: number, url: string) => void,
	signal?: AbortSignal,
) => {
	let missing: number[] = []

	for (const id of new Set(ids)) {
		const url = found.get(`${kind}:${id}`)

		if (url) {
			show(id, url)
		} else {
			missing.push(id)
		}
	}

	for (let attempt = 0; missing.length && attempt <= PENDING_TRIES; attempt++) {
		if (attempt) {
			await delay(PENDING_WAIT)
		}

		const pending: number[] = []

		for (const batch of chunks(missing, BATCH.thumbnails)) {
			if (signal?.aborted) {
				return
			}

			const [thumbKind, size] = ICONS[kind]
			const answer = await orNull(
				api.thumbnails.of({ kind: thumbKind, ids: batch, size, format: "Webp" }, { signal }),
			)

			for (const item of answer ?? []) {
				if (item.state === "Pending") {
					pending.push(item.targetId)
				} else if (item.imageUrl) {
					found.set(`${kind}:${item.targetId}`, item.imageUrl)
					show(item.targetId, item.imageUrl)
				}
			}
		}

		missing = pending
	}
}
