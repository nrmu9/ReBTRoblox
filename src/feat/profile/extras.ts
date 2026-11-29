import { SETTINGS } from "@/feat/settings"
import { ageCheckFact } from "@/feat/profile/ageCheck"
import { initFollowsYou } from "@/feat/profile/followsYou"
import { friendedFromFact, initFriendedFromCards } from "@/feat/profile/friendedFrom"
import { idVerificationFact } from "@/feat/profile/idVerification"
import { initMutualFriends } from "@/feat/profile/mutualFriends"
import { initMutualsTab } from "@/feat/profile/mutualsTab"
import { showProfileFacts } from "@/feat/profile/profileFacts"

export const initProfileExtras = (me: number, userId: number, signal: AbortSignal): void => {
	const own = me === userId

	if (!own && SETTINGS.get("profile.followsYou")) {
		void initFollowsYou(userId, signal)
	}

	if (!own && SETTINGS.get("profile.mutualFriends")) {
		void initMutualFriends(me, userId, signal)
	}

	showProfileFacts(
		[
			!own && SETTINGS.get("profile.friendedFrom") ? friendedFromFact(me, userId) : null,
			SETTINGS.get("profile.ageCheckBadge") ? ageCheckFact(userId) : null,
			SETTINGS.get("profile.idVerifiedBadge") ? idVerificationFact(userId) : null,
		].filter((fact) => fact !== null),
		signal,
	)
}

export const initFriendsPageExtras = (me: number, userId: number | null): void => {
	const own = userId === null || userId === me

	if (!own && SETTINGS.get("profile.mutualFriends")) {
		initMutualsTab(me, userId)
	}

	if (own && SETTINGS.get("profile.friendedFrom")) {
		void initFriendedFromCards(me)
	}
}
