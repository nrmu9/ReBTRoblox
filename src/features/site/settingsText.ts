import { defineSettingsText } from "@/platform/settings/text"
import { siteSettings } from "@/features/site/settings"

export const siteSettingsText = defineSettingsText(siteSettings, {
	hideSponsored: {
		label: "Hide Sponsored Games",
		desc: "Hides sponsored games",
		panel: { page: "general", order: 10 },
	},
	fastSearch: {
		label: "Quick Search",
		desc: "Shows matching friends and users as you type in search",
		panel: { page: "general", order: 30 },
	},
	fastSearchGames: {
		label: "Search Experiences",
		desc: "Also shows the top experiences for what you type",
		requires: "general.fastSearch",
		panel: { page: "general", order: 40 },
	},
	fastSearchItems: {
		label: "Search Marketplace",
		desc: "Also shows the top Marketplace items for what you type",
		requires: "general.fastSearch",
		panel: { page: "general", order: 50 },
	},
	fastSearchHistory: {
		label: "Recent Searches",
		desc: "Lists your last searches when you click the empty search box",
		requires: "general.fastSearch",
		panel: { page: "general", order: 60 },
	},
	slashToSearch: {
		label: "Press / to Search",
		desc: "Jumps to the search box when you press / anywhere on the site",
		panel: { page: "general", order: 65 },
	},
	voiceChatStatus: {
		label: "Voice Chat Status",
		desc: "Shows your voice chat status in the top bar",
		panel: { page: "general", order: 70 },
	},
	enableContextMenus: {
		label: "Copy ID Menu Items",
		desc: "Adds a Copy ID option when you right-click games, items and users",
		panel: { page: "general", order: 80 },
	},
	twelveHourClock: {
		label: "12-Hour Clock",
		desc: "Shows times like 5:30 PM instead of 17:30",
		panel: { page: "general", order: 110 },
	},
	streamerMode: {
		label: "Streamer Mode",
		desc: "Hides your Robux balance, email, phone number, birthday, account location and where you're signed in, so they can't show on stream",
		search: "privacy hide personal info robux balance email phone birthday location",
		panel: { page: "general", order: 115 },
	},
	quickRemove: {
		label: "Quick Unfriend, Unfollow and Leave",
		desc: "Lets you unfriend, unfollow or leave straight from your friends, following and communities lists. It asks first",
		panel: { page: "general", order: 120 },
	},
	bulkUnblock: {
		label: "Unblock Several at Once",
		desc: "Adds Select to your blocked users in Roblox's settings so you can unblock several people in one go. It lists them and asks first",
		panel: { page: "general", order: 130 },
	},
	richLinks: {
		label: "Rich Roblox Links",
		desc: "Shows Roblox links in descriptions as the game, person, community or item they point to, with its icon",
		panel: { page: "general", order: 140 },
	},
	missingPictures: {
		label: "Fill In Missing Pictures",
		desc: "When Roblox blocks an avatar or outfit picture, draws it from what they're wearing. Also keeps waiting for pictures Roblox gave up on",
		panel: { page: "general", order: 145 },
	},
	whatsNew: {
		label: "Show What's New",
		desc: "Shows what changed after an update. Click the version number at the top to see it again",
		panel: { page: "general", order: 150 },
	},
	rateLimitNotice: {
		label: "Rate Limit Notice",
		desc: "Shows a small notice in the corner while Roblox is rate limiting ReBTRoblox",
		panel: { page: "general", order: 160 },
	},
	hideChat: {
		inverted: true,
		label: "Show Chat",
		desc: "Shows the chat in the corner of the page",
		panel: { page: "general", section: "chat", order: 10 },
	},
	smallChatButton: {
		label: "Minimize Chat",
		desc: "Shrinks the chat into a small button",
		requires: "!general.hideChat",
		panel: { page: "general", section: "chat", order: 20 },
	},
	classicChat: {
		label: "Classic Chat Windows",
		desc: "Opens each chat in its own small window, instead of Roblox's new single window. Only works while Roblox keeps the old version around",
		requires: "!general.hideChat",
		panel: { page: "general", section: "chat", order: 25 },
	},
	fixChatMessages: {
		label: "Fix Missing Messages",
		desc: "Fixes chats that are missing messages or only show the newest one. Also stops chat from breaking when you have a lot of Roblox tabs open",
		requires: "!general.hideChat",
		panel: { page: "general", section: "chat", order: 30 },
	},
	chatSearch: {
		label: "Search Messages",
		desc: "Adds a search button to chats that searches the whole conversation",
		requires: "!general.hideChat",
		panel: { page: "general", section: "chat", order: 40 },
	},
	syncSettings: {
		label: "Sync Settings",
		desc: "Syncs your settings to other browsers signed in to the same Firefox or Chrome account. They also come back after a reinstall. Recorded activity isn't synced",
		panel: { page: "backup", order: 10 },
	},
})
