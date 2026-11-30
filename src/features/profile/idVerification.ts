import type { ProfileFact } from "@/features/profile/profileFacts"
import { isIdVerified } from "@/features/profile/social"

export const idVerificationFact = async (userId: number): Promise<ProfileFact | null> => {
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
