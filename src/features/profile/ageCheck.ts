import type { ProfileFact } from "@/features/profile/profileFacts"
import { isAgeChecked } from "@/features/profile/social"

/** Nothing unless it's certain, as the items can be deleted and an inventory hidden. */
export const ageCheckFact = async (userId: number): Promise<ProfileFact | null> =>
	(await isAgeChecked(userId))
		? {
				icon: "icon-filled-shield-check",
				text: "Age checked",
				title: "Has an item Roblox gives for completing its age check",
			}
		: null
