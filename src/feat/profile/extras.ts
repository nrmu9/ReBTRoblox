import { SETTINGS } from "@/feat/settings"
import { ageCheckFact } from "@/feat/profile/ageCheck"
import { initFollowsYou } from "@/feat/profile/followsYou"
import { friendedFromFact, initFriendedFromCards } from "@/feat/profile/friendedFrom"
import { idVerificationFact } from "@/feat/profile/idVerification"
import { initMutualFriends } from "@/feat/profile/mutualFriends"
import { initMutualsTab } from "@/feat/profile/mutualsTab"
import { showProfileFacts } from "@/feat/profile/profileFacts"
import { initRequestCards } from "@/feat/profile/friendRequestCards"
import { initRequestFilters } from "@/feat/profile/friendRequestFilters"
import { addPinMenuItem } from "@/feat/profile/pinnedFriends"
import { initProfileNotes } from "@/feat/profile/profileNotes"
import { addAvatarDownload } from "@/feat/profile/avatarDownload"
import { addOutfitsViewer } from "@/feat/profile/outfitsViewer"
import { initWearingGroups } from "@/feat/profile/wearingGroups"
import { showPlayedTogether } from "@/feat/profile/playedTogether"
import { initBulkUnfriend } from "@/feat/profile/bulkUnfriend"
import { showFriendCardSubplaces, showProfileSubplace } from "@/feat/social/subplace"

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

	if (!own && SETTINGS.get("profile.pinnedFriends")) {
		void addPinMenuItem(me, userId, signal)
	}

	if (!own && SETTINGS.get("profile.profileNotes")) {
		void initProfileNotes(userId, signal)
	}

	if (SETTINGS.get("profile.wearingGroups")) {
		initWearingGroups(userId, signal)
	}

	if (SETTINGS.get("profile.avatarDownload")) {
		addAvatarDownload(userId, signal)
	}

	if (SETTINGS.get("profile.outfitsViewer")) {
		addOutfitsViewer(userId, signal)
	}

	if (!own && SETTINGS.get("profile.currentSubplace")) {
		showProfileSubplace(userId, signal)
	}

	if (!own && SETTINGS.get("profile.playedTogether")) {
		void showPlayedTogether(userId, signal)
	}
}

export const initFriendsPageExtras = (me: number, userId: number | null): void => {
	const own = userId === null || userId === me

	if (!own && SETTINGS.get("profile.mutualFriends")) {
		initMutualsTab(me, userId)
	}

	if (own && SETTINGS.get("profile.friendedFrom")) {
		void initFriendedFromCards(me)
	}

	// The friends page loads afresh each time, so nothing stops these.
	const page = new AbortController().signal

	if (own && SETTINGS.get("profile.friendRequestDetails")) {
		initRequestCards(page)
	}

	if (own && SETTINGS.get("profile.friendRequestFilters")) {
		initRequestFilters(page)
	}

	if (SETTINGS.get("profile.currentSubplace")) {
		showFriendCardSubplaces()
	}

	if (own && SETTINGS.get("profile.bulkUnfriend")) {
		initBulkUnfriend(me, page)
	}
}
