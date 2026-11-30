import type { Feature } from "@/core/features/define"
import { bulkUnblockFeature } from "@/feat/bulkUnblock"
import { profileHiddenGamesFeature } from "@/feat/hiddenGames/pages"
import { bannedProfileFeature } from "@/feat/hiddenPages/profilePage"
import { instantJoinFeature } from "@/feat/instantJoin"
import { avatarDownloadFeature } from "@/feat/profile/avatarDownload"
import { bulkUnfriendFeature } from "@/feat/profile/bulkUnfriend"
import { robloxLayoutCommunitiesFeature } from "@/feat/profile/communityTools"
import { profileExactCountsFeature } from "@/feat/profile/exactCounts"
import { followsYouFeature } from "@/feat/profile/followsYou"
import { friendedFromCardsFeature } from "@/feat/profile/friendedFrom"
import { friendRequestCardsFeature } from "@/feat/profile/friendRequestCards"
import { friendRequestFiltersFeature } from "@/feat/profile/friendRequestFilters"
import { fullFriendsFeature } from "@/feat/profile/fullFriends"
import { avatarMenuFeature, avatarPictureFeature } from "@/feat/profile/layout/avatar"
import { classicHeaderFeature } from "@/feat/profile/layout/classicHeader"
import { embedInventoryFeature } from "@/feat/profile/layout/embedInventory"
import { profileLayoutFeature } from "@/feat/profile/layout/index"
import { lastSeenFeature } from "@/feat/profile/layout/lastSeen"
import { mutualFriendsFeature } from "@/feat/profile/mutualFriends"
import { mutualsTabFeature } from "@/feat/profile/mutualsTab"
import { outfitsViewerFeature } from "@/feat/profile/outfitsViewer"
import { profilePinFriendFeature } from "@/feat/profile/pinnedFriends"
import { playedTogetherFeature } from "@/feat/profile/playedTogether"
import { profileFactsFeature } from "@/feat/profile/profileFacts"
import { profileNotesFeature } from "@/feat/profile/profileNotes"
import { wearingGroupsFeature } from "@/feat/profile/wearingGroups"
import { quickRemoveFriendsFeature } from "@/feat/quickRemove"
import { sendRobuxProfileFeature } from "@/feat/robux/sendRobux"
import { friendCardSubplacesFeature, profileSubplaceFeature } from "@/feat/social/subplace"

// Profile, friends, banned profile and account pages, run from js/pages/people.js; each list starts in order.

export const profile = [
	instantJoinFeature,
	profileHiddenGamesFeature,
	followsYouFeature,
	mutualFriendsFeature,
	profileFactsFeature,
	profilePinFriendFeature,
	profileNotesFeature,
	wearingGroupsFeature,
	avatarDownloadFeature,
	outfitsViewerFeature,
	profileSubplaceFeature,
	playedTogetherFeature,
	sendRobuxProfileFeature,
	robloxLayoutCommunitiesFeature,
	profileExactCountsFeature,
	fullFriendsFeature,
	profileLayoutFeature,
	avatarPictureFeature,
	avatarMenuFeature,
	classicHeaderFeature,
	lastSeenFeature,
	embedInventoryFeature,
] as const satisfies readonly Feature<string, "profile">[]

export const friends = [
	quickRemoveFriendsFeature,
	mutualsTabFeature,
	friendedFromCardsFeature,
	friendRequestCardsFeature,
	friendRequestFiltersFeature,
	friendCardSubplacesFeature,
	bulkUnfriendFeature,
] as const satisfies readonly Feature<string, "friends">[]

export const bannedprofile = [bannedProfileFeature] as const satisfies readonly Feature<
	string,
	"bannedprofile"
>[]

export const account = [bulkUnblockFeature] as const satisfies readonly Feature<string, "account">[]
