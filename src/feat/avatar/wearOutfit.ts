import { api, isApiError, orNull } from "@/api"
import { delay } from "@/core/util"
import { lookUpdates, parseLook, refusedAssets, type AvatarLook } from "@/feat/avatar/outfits"

// Roblox's editor pauses this long between the writes of an outfit.
const WRITE_GAP = 100

export type WearResult =
	{ ok: true; refused: number } | { ok: false; reason: "failed" | "challenge" | "limited"; applied: number }

export const readCurrentLook = async (): Promise<AvatarLook | null> =>
	parseLook((await orNull(api.avatar.look()))?.model)

export const readOutfitLook = async (outfitId: number): Promise<AvatarLook | null> =>
	parseLook((await orNull(api.avatar.outfitLook({ outfitId })))?.model)

/** One write at a time; stops at the first refusal, as the rest would land on a half-changed avatar. */
export const putOnLook = async (look: AvatarLook, current: AvatarLook | null): Promise<WearResult> => {
	let refused = 0

	for (const [index, body] of lookUpdates(look, current).entries()) {
		if (index > 0) {
			await delay(WRITE_GAP)
		}

		let answer: { json: unknown }

		try {
			answer = await api.avatar.update({ update: body })
		} catch (err) {
			if (!isApiError(err)) {
				throw err
			}

			const reason = err.challenged ? "challenge" : err.status === 429 ? "limited" : "failed"
			return { ok: false, reason, applied: index }
		}

		refused += refusedAssets(answer.json).length
	}

	return { ok: true, refused }
}
