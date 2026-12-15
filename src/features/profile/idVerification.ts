import type { ProfileFact } from "@/features/profile/profileFacts"
import { isIdVerified } from "@/features/profile/social"
import { users } from "@/api/cache"
import type { UserId } from "@/api/ids"

const hasVerifiedBadge = async (userId: UserId): Promise<boolean> =>
	(await users.get(userId).catch(() => null))?.hasVerifiedBadge === true

export const idVerificationFact = async (userId: UserId): Promise<ProfileFact | null> => {
	// Roblox's ID record is missing for some people with the badge.
	if (await hasVerifiedBadge(userId)) {
		return {
			icon: "icon-filled-circle-check",
			text: "ID verified",
			title: "Has Roblox's Verified Badge, which requires verifying with an ID",
		}
	}

	const verified = await isIdVerified(userId)

	if (verified === null) {
		return null
	}

	return verified
		? {
				icon: "icon-filled-circle-check",
				text: "ID verified",
				title: "Verified their identity with a government ID",
			}
		: {
				icon: "icon-regular-circle-check",
				text: "Not ID verified",
				title: "Hasn't verified their identity with a government ID",
				muted: true,
			}
}
