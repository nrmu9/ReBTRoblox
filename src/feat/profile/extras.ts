import { SETTINGS } from "@/feat/settings"
import { ageCheckFact } from "@/feat/profile/ageCheck"
import { initFollowsYou } from "@/feat/profile/followsYou"
import { friendedFromFact, initFriendedFromCards } from "@/feat/profile/friendedFrom"
import { idVerificationFact } from "@/feat/profile/idVerification"
import { initMutualFriends } from "@/feat/profile/mutualFriends"
import { initMutualsTab } from "@/feat/profile/mutualsTab"
import { showProfileFacts } from "@/feat/profile/profileFacts"

// Who someone is to you, on their profile and friends page: whether they
// follow you, the friends you share, where you became friends, and whether
// they did Roblox's age and ID checks. All of it is in Roblox's own header and
// About, so it works whichever profile layout is on.

/** `userId`'s profile, as `me`, until `signal` says the page moved on. */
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

/** A friends page: `userId`'s, or your own when it has none in its address. */
export const initFriendsPageExtras = (me: number, userId: number | null): void => {
	const own = userId === null || userId === me

	if (!own && SETTINGS.get("profile.mutualFriends")) {
		initMutualsTab(me, userId)
	}

	if (own && SETTINGS.get("profile.friendedFrom")) {
		void initFriendedFromCards(me)
	}
}
