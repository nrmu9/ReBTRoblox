import type { ProfileFact } from "@/feat/profile/profileFacts"
import { isAgeChecked } from "@/feat/profile/social"

/** Whether someone completed Roblox's age check, as a fact for their About. */
export const ageCheckFact = async (userId: number): Promise<ProfileFact | null> => {
	const checked = await isAgeChecked(userId)

	if (checked === null) {
		return null
	}

	return checked
		? {
				icon: "icon-filled-shield-check",
				text: "Age checked",
				title: "Completed Roblox's age check",
			}
		: {
				icon: "icon-regular-shield-check",
				text: "Not age checked",
				title: "Doesn't own the items Roblox gives for its age check, which can mean they deleted them",
				muted: true,
			}
}
