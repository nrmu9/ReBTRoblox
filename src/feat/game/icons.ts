import { delay, getJson } from "@/core/util"
import { BATCH, chunks } from "@/rbx/requests"

// Icons for the cards the Store and Subplaces tabs add: asked for a batch at a
// time, kept once found, and asked again for a while when Roblox is still
// making them, as it does for icons nobody has looked at in a long time.

export type IconKind = "asset" | "place"

const ICON_URL: Record<IconKind, (ids: number[]) => string> = {
	// The size Roblox's own product cards in the store use.
	asset: (ids) =>
		`https://thumbnails.roblox.com/v1/assets?assetIds=${ids.join(",")}&size=150x150&format=Webp`,
	// The size Roblox's own game cards use.
	place: (ids) =>
		`https://thumbnails.roblox.com/v1/places/gameicons?placeIds=${ids.join(",")}&size=256x256&format=Webp`,
}

/** How many times icons still being made are asked for again, and how long apart. */
const PENDING_TRIES = 4
const PENDING_WAIT = 1500

const found = new Map<string, string>()

interface ThumbnailAnswer {
	targetId: number
	state: string
	imageUrl?: string | null
}

/**
 * Calls `show` with each icon's address as soon as it is known, from what was
 * found before or from Roblox. Icons Roblox can't give never call it.
 */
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

			const answer = await getJson<{ data?: ThumbnailAnswer[] }>(ICON_URL[kind](batch))

			for (const item of answer?.data ?? []) {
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
