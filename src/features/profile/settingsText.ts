import { defineSettingsText, optionLabels } from "@/platform/settings/text"
import { profileSettings } from "@/features/profile/settings"
import { FRIENDS_TABS } from "@/features/site/defaultTabs"

export const profileSettingsText = defineSettingsText(profileSettings, {
	enabled: {
		label: "Profile layout",
		desc: "Uses the ReBTRoblox profile layout",
		panel: { page: "profile", master: true },
	},
	classicLayout: {
		label: "Classic Layout",
		desc: "Puts the avatar back inside About instead of the big banner at the top",
		panel: { page: "profile", order: 10 },
	},
	classicHeader: {
		label: "Classic Header",
		desc: "Brings back the old profile header. Extra buttons go in the ... menu",
		requires: "profile.classicLayout",
		panel: { page: "profile", order: 20 },
	},
	embedInventoryEnabled: {
		label: "Embed Inventory",
		desc: "Shows the inventory on the profile",
		panel: { page: "profile", order: 30 },
	},
	exactCounts: {
		label: "Exact Follower Counts",
		desc: "Shows exact friend, follower and following counts",
		panel: { page: "profile", order: 50 },
	},
	fullFriends: {
		label: "Full Friends Warning",
		desc: "Turns the friend count red when someone hits Roblox's limit of 1,000 friends",
		panel: { page: "profile", order: 130 },
	},
	mutualCommunities: {
		label: "Mark Mutual Communities",
		desc: "Puts the communities you share first and marks them",
		panel: { page: "profile", order: 40 },
	},
	instantJoin: {
		label: "Instant Join",
		desc: "Adds a button to profiles that waits until someone is in a game and then puts you in their server. Their joins must be open to everyone, or you must be friends",
		requires: "none",
		panel: { page: "profile", order: 60 },
	},
	instantJoinDeeplink: {
		label: "Join Through Deeplinks",
		desc: "Opens Roblox with a link straight to their server. When off, it joins through Roblox's own launcher instead",
		requires: "profile.instantJoin",
		panel: { page: "profile", order: 70 },
	},
	followsYou: {
		label: "Follows You",
		desc: 'Adds a "Follows you" tag beside the username of people who follow you',
		requires: "none",
		panel: { page: "profile", order: 80 },
	},
	mutualFriends: {
		label: "Mutual Friends",
		desc: "Shows how many friends you share with someone after their follower counts. Click it to see them in a Mutuals tab on their friends page",
		requires: "none",
		panel: { page: "profile", order: 90 },
	},
	friendedFrom: {
		label: "Friended From",
		desc: "Shows where you became friends with someone, such as in an experience or from search. It appears in their About and on your friends page",
		requires: "none",
		panel: { page: "profile", order: 100 },
	},
	ageCheckBadge: {
		label: "Age Check",
		desc: "Shows in About that someone completed Roblox's age check when their inventory or avatar reveals it",
		requires: "none",
		panel: { page: "profile", order: 110 },
	},
	idVerifiedBadge: {
		label: "ID Verification",
		desc: "Shows in About whether someone verified their identity with an ID, when Roblox has a record of it or they have the Verified Badge",
		requires: "none",
		panel: { page: "profile", order: 120 },
	},
	usernameInTitle: {
		label: "Username in Tab Title",
		desc: "Adds the username to the tab's title on profiles, like Name (@username) - Roblox",
		requires: "none",
		panel: { page: "profile", order: 125 },
	},
	friendRequestDetails: {
		label: "Friend Request Details",
		desc: "Shows when each friend request was sent and where from, such as search or an experience",
		requires: "none",
		panel: { page: "profile", order: 150 },
	},
	friendRequestFilters: {
		label: "Friend Request Filters",
		desc: "Lets you sort and filter your friend requests by where they came from, mutual friends, account age and verified badge",
		requires: "none",
		panel: { page: "profile", order: 160 },
	},
	pinnedFriends: {
		label: "Pinned Friends",
		desc: "Lets you pin friends so they come first on Home, your profile and your friends list. Pin from the ... menu on their profile or the pin on their tile",
		requires: "none",
		panel: { page: "profile", order: 170 },
	},
	friendsTab: {
		options: optionLabels(FRIENDS_TABS),
		label: "Default Friends Tab",
		desc: "The tab friends lists open on when the link doesn't pick one. Requests only applies to your own list",
		requires: "none",
		panel: { page: "profile", order: 175 },
	},
	friendLabels: {
		label: "Friend Labels",
		desc: "Lets you make labels like Family or School. Give them to people from the ... menu on their profile or the tag on their card. Labels show on profiles and friend cards, and your friends list can filter by them",
		requires: "none",
		panel: { page: "profile", order: 172 },
	},
	sortFriends: {
		label: "Sort Friends",
		desc: "Lets you sort a friends list by who's online, by name or by who was on most recently. Pinned friends stay first",
		requires: "none",
		panel: { page: "profile", order: 176 },
	},
	profileNotes: {
		label: "Private Notes",
		desc: "Lets you keep a note on someone's profile from its ... menu. Only you see it, and it stays in this browser",
		requires: "none",
		panel: { page: "profile", order: 180 },
	},
	wearingGroups: {
		label: "Group Currently Wearing",
		desc: "Sorts the items someone is wearing under Accessories, Clothing, Body, Animations and Emotes",
		requires: "none",
		panel: { page: "profile", order: 200 },
	},
	avatarDownload: {
		label: "Download Avatar",
		desc: "Adds Download avatar to the ... menu on profiles. It saves the person's full-body picture as a PNG with a clear background",
		requires: "none",
		panel: { page: "profile", order: 210 },
	},
	outfitsViewer: {
		label: "View Outfits",
		desc: "Adds View outfits to the ... menu on profiles. It shows someone's saved outfits and what is in each",
		requires: "none",
		panel: { page: "profile", order: 220 },
	},
	currentSubplace: {
		label: "Exact Subplace",
		desc: "Shows the place someone is in when it isn't the game's main one, like a trading hub. It appears after the game's name on their profile, your friends list, quick search and Activity",
		requires: "none",
		panel: { page: "profile", order: 230 },
	},
	playedTogether: {
		label: "Played Together",
		desc: "Shows the game you play most with a friend under their name. It links to the game",
		requires: "none",
		panel: { page: "profile", order: 240 },
	},
	communityTools: {
		label: "Sort and Filter Communities",
		desc: "Lets you sort the communities on a profile by rank, members or name, and filter them. Also shows each role",
		requires: "none",
		panel: { page: "profile", order: 250 },
	},
	badgeDates: {
		label: "Badge Earned Dates",
		desc: "Shows when someone earned each of the badges on their profile",
		requires: "none",
		panel: { page: "profile", order: 255 },
	},
	bulkUnfriend: {
		label: "Unfriend Several at Once",
		desc: "Adds Select to your friends list for unfriending several friends at once. It can also pick everyone who's offline or shares no friends with you. It lists them and asks first",
		requires: "none",
		panel: { page: "profile", order: 260 },
	},
})
