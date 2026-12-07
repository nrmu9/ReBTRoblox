import { choice, defineSettings, hidden, toggle } from "@/platform/settings/declare"
import { FRIENDS_TABS } from "@/features/site/defaultTabs"

export const profileSettings = defineSettings("profile", {
	enabled: toggle(true),
	classicLayout: toggle(true),
	classicHeader: toggle(false),
	embedInventoryEnabled: toggle(true),
	exactCounts: toggle(true),
	fullFriends: toggle(true),
	mutualCommunities: toggle(true),
	instantJoin: toggle(true),
	instantJoinDeeplink: toggle(true),
	followsYou: toggle(true),
	mutualFriends: toggle(true),
	friendedFrom: toggle(true),
	ageCheckBadge: toggle(true),
	idVerifiedBadge: toggle(true),
	usernameInTitle: toggle(true),
	friendRequestDetails: toggle(true),
	friendRequestFilters: toggle(true),
	pinnedFriends: toggle(true),
	friendsTab: choice(
		FRIENDS_TABS.map(([value]) => value),
		"none",
	),
	// JSON list of the friends pinned first, in the order they were pinned
	pinnedFriendIds: hidden({ default: "", private: true }),
	friendLabels: toggle(true),
	// JSON of the labels and who has them (src/features/profile/labelBook.ts)
	friendLabelData: hidden({ default: "", private: true }),
	sortFriends: toggle(true),
	friendSort: hidden({ default: "default", validValues: ["default", "status", "name", "recent"] }),
	profileNotes: toggle(true),
	wearingGroups: toggle(true),
	avatarDownload: toggle(true),
	outfitsViewer: toggle(true),
	currentSubplace: toggle(true),
	playedTogether: toggle(true),
	communityTools: toggle(true),
	badgeDates: toggle(true),
	bulkUnfriend: toggle(true),
})
