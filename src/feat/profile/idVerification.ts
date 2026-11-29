import type { ProfileFact } from "@/feat/profile/profileFacts"
import { isIdVerified } from "@/feat/profile/social"

/** Whether someone verified their identity with an ID, as a fact for their About. */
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
