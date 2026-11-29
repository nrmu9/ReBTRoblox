import { delay, getJson } from "@/core/util"
import { lookUpdates, parseLook, refusedAssets, type AvatarLook } from "@/feat/avatar/outfits"
import { xsrfFetch } from "@/rbx/RobloxApi"

const AVATAR = "https://avatar.roblox.com/v4/avatar"
const SELECTION_TYPES = [0, 1, 2, 3, 4, 5].map((type) => `selectionTypes=${type}`).join("&")
// Roblox's editor pauses this long between the writes of an outfit.
const WRITE_GAP = 100

export type WearResult =
	{ ok: true; refused: number } | { ok: false; reason: "failed" | "challenge" | "limited"; applied: number }

export const readCurrentLook = async (): Promise<AvatarLook | null> =>
	parseLook((await getJson(`${AVATAR}?${SELECTION_TYPES}`))?.avatarModel)

export const readOutfitLook = async (outfitId: number): Promise<AvatarLook | null> =>
	parseLook(
		(
			await getJson(
				`https://avatar.roblox.com/v4/outfits/${outfitId}/details?checkAssetAvailability=true`,
			)
		)?.outfitModel,
	)

/** One write at a time; stops at the first refusal, as the rest would land on a half-changed avatar. */
export const putOnLook = async (look: AvatarLook, current: AvatarLook | null): Promise<WearResult> => {
	let refused = 0

	for (const [index, body] of lookUpdates(look, current).entries()) {
		if (index > 0) {
			await delay(WRITE_GAP)
		}

		const res = await xsrfFetch(AVATAR, {
			method: "PATCH",
			credentials: "include",
			headers: { "Content-Type": "application/json" },
			xsrf: true,
			body: JSON.stringify(body),
		}).catch(() => null)

		if (!res?.ok) {
			return {
				ok: false,
				reason: res?.headers.get("rblx-challenge-id")
					? "challenge"
					: res?.status === 429
						? "limited"
						: "failed",
				applied: index,
			}
		}

		refused += refusedAssets(await res.json().catch(() => null)).length
	}

	return { ok: true, refused }
}
