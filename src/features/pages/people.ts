import type { Feature } from "@/runtime/define"
import { bulkUnblockFeature } from "@/features/privacy/bulkUnblock"
import { streamerSessionsFeature } from "@/features/privacy/streamerMode"
import { profileHiddenGamesFeature } from "@/features/hiddenGames/pages"
import { bannedProfileFeature } from "@/features/hiddenPages/profilePage"
import { instantJoinFeature } from "@/features/profile/instantJoin"
import { avatarDownloadFeature } from "@/features/profile/avatarDownload"
import { bulkUnfriendFeature } from "@/features/profile/bulkUnfriend"
import { robloxLayoutCommunitiesFeature } from "@/features/profile/communityTools"
import { profileExactCountsFeature } from "@/features/profile/exactCounts"
import { followsYouFeature } from "@/features/profile/followsYou"
import { friendedFromCardsFeature } from "@/features/profile/friendedFrom"
import { friendRequestCardsFeature } from "@/features/profile/friendRequestCards"
import { friendRequestFiltersFeature } from "@/features/profile/friendRequestFilters"
import { fullFriendsFeature } from "@/features/profile/fullFriends"
import { avatarMenuFeature, avatarPictureFeature } from "@/features/profile/layout/avatar"
import { classicHeaderFeature } from "@/features/profile/layout/classicHeader"
import { embedInventoryFeature } from "@/features/profile/layout/embedInventory"
import { profileLayoutFeature } from "@/features/profile/layout/index"
import { lastSeenFeature } from "@/features/profile/layout/lastSeen"
import { mutualFriendsFeature } from "@/features/profile/mutualFriends"
import { mutualsTabFeature } from "@/features/profile/mutualsTab"
import { outfitsViewerFeature } from "@/features/profile/outfitsViewer"
import { profilePinFriendFeature } from "@/features/profile/pinnedFriends"
import { playedTogetherFeature } from "@/features/profile/playedTogether"
import { profileFactsFeature } from "@/features/profile/profileFacts"
import { profileNotesFeature } from "@/features/profile/profileNotes"
import { friendCardLabelsFeature, profileLabelsFeature } from "@/features/profile/friendLabels"
import { labelFilterFeature, sortFriendsFeature } from "@/features/profile/friendsView"
import { wearingGroupsFeature } from "@/features/profile/wearingGroups"
import { usernameTitleFeature } from "@/features/profile/usernameTitle"
import { profileBadgeDatesFeature } from "@/features/badges/earnedDates"
import { quickRemoveFriendsFeature } from "@/features/social/quickRemove"
import { sendRobuxProfileFeature } from "@/features/robux/sendRobux"
import { friendCardSubplacesFeature, profileSubplaceFeature } from "@/features/social/subplace"
import { profileHideMenuFeature } from "@/features/hiding/creatorMenus"
import { friendsPageFeature, keepProfileFeature } from "@/features/activity/keepPages"

// Profile, friends, banned profile and account pages, run from js/pages/people.js. Each list starts in order.

export const profile = [
	instantJoinFeature,
	profileHiddenGamesFeature,
	followsYouFeature,
	mutualFriendsFeature,
	profileFactsFeature,
	profilePinFriendFeature,
	profileNotesFeature,
	profileLabelsFeature,
	profileHideMenuFeature,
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
	usernameTitleFeature,
	profileBadgeDatesFeature,
	keepProfileFeature,
] as const satisfies readonly Feature<string, "profile">[]

export const friends = [
	quickRemoveFriendsFeature,
	mutualsTabFeature,
	friendedFromCardsFeature,
	friendRequestCardsFeature,
	friendRequestFiltersFeature,
	friendCardSubplacesFeature,
	bulkUnfriendFeature,
	sortFriendsFeature,
	labelFilterFeature,
	friendCardLabelsFeature,
	friendsPageFeature,
] as const satisfies readonly Feature<string, "friends">[]

export const bannedprofile = [bannedProfileFeature] as const satisfies readonly Feature<
	string,
	"bannedprofile"
>[]

export const account = [bulkUnblockFeature, streamerSessionsFeature] as const satisfies readonly Feature<
	string,
	"account"
>[]
