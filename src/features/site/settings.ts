import { defineSettings, hidden, toggle } from "@/platform/settings/declare"

/** Site-wide features: src/features/site, and the general ones of other areas. */
export const siteSettings = defineSettings("general", {
	theme: hidden({ default: "default", validValues: ["default", "simblk", "sky", "red"] }),
	themeHotReload: hidden({ default: false }),

	hideSponsored: toggle({
		default: false,
		label: "Hide Sponsored Games",
		desc: "Hides sponsored games",
		panel: { page: "general", order: 10 },
	}),
	fastSearch: toggle({
		default: true,
		label: "Quick Search",
		desc: "Shows matching friends and users as you type in search",
		panel: { page: "general", order: 30 },
	}),
	fastSearchGames: toggle({
		default: true,
		label: "Search Experiences",
		desc: "Also shows the top experiences for what you type",
		requires: "general.fastSearch",
		panel: { page: "general", order: 40 },
	}),
	fastSearchItems: toggle({
		default: true,
		label: "Search Marketplace",
		desc: "Also shows the top Marketplace items for what you type",
		requires: "general.fastSearch",
		panel: { page: "general", order: 50 },
	}),
	fastSearchHistory: toggle({
		default: true,
		label: "Recent Searches",
		desc: "Lists your last searches when you click the empty search box",
		requires: "general.fastSearch",
		panel: { page: "general", order: 60 },
	}),
	slashToSearch: toggle({
		default: true,
		label: "Press / to Search",
		desc: "Jumps to the search box when you press / anywhere on the site",
		panel: { page: "general", order: 65 },
	}),
	voiceChatStatus: toggle({
		default: true,
		label: "Voice Chat Status",
		desc: "Shows your voice chat status in the top bar",
		panel: { page: "general", order: 70 },
	}),
	enableContextMenus: toggle({
		default: true,
		label: "Copy ID Menu Items",
		desc: "Adds a Copy ID option when you right-click games, items and users",
		panel: { page: "general", order: 80 },
	}),
	twelveHourClock: toggle({
		default: false,
		label: "12-Hour Clock",
		desc: "Shows times like 5:30 PM instead of 17:30",
		panel: { page: "general", order: 110 },
	}),
	streamerMode: toggle({
		default: false,
		label: "Streamer Mode",
		desc: "Hides your Robux balance, email, phone number, birthday, account location and where you're signed in, so they can't show on stream",
		search: "privacy hide personal info robux balance email phone birthday location",
		panel: { page: "general", order: 115 },
	}),
	quickRemove: toggle({
		default: true,
		label: "Quick Unfriend, Unfollow and Leave",
		desc: "Lets you unfriend, unfollow or leave straight from your friends, following and communities lists. It asks first",
		panel: { page: "general", order: 120 },
	}),
	bulkUnblock: toggle({
		default: true,
		label: "Unblock Several at Once",
		desc: "Adds Select to your blocked users in Roblox's settings, to unblock several people in one go. It lists them and asks first",
		panel: { page: "general", order: 130 },
	}),
	richLinks: toggle({
		default: true,
		label: "Rich Roblox Links",
		desc: "Shows Roblox links in descriptions as the game, person, community or item they point to, with its icon",
		panel: { page: "general", order: 140 },
	}),
	missingPictures: toggle({
		default: true,
		label: "Fill In Missing Pictures",
		desc: "Draws avatars and outfits whose pictures Roblox blocked from what they're wearing, and keeps waiting for pictures Roblox gave up on",
		panel: { page: "general", order: 145 },
	}),
	whatsNew: toggle({
		default: true,
		label: "Show What's New",
		desc: "Shows what changed after an update. Click the version number at the top to see it again",
		panel: { page: "general", order: 150 },
	}),
	rateLimitNotice: toggle({
		default: true,
		label: "Rate Limit Notice",
		desc: "Shows a small notice in the corner while Roblox is rate limiting ReBTRoblox",
		panel: { page: "general", order: 160 },
	}),

	hideChat: toggle({
		default: false,
		inverted: true,
		label: "Show Chat",
		desc: "Shows the chat in the corner of the page",
		panel: { page: "general", section: "chat", order: 10 },
	}),
	smallChatButton: toggle({
		default: true,
		label: "Minimize Chat",
		desc: "Shrinks the chat into a small button",
		requires: "!general.hideChat",
		panel: { page: "general", section: "chat", order: 20 },
	}),
	fixChatMessages: toggle({
		default: true,
		label: "Fix Missing Messages",
		desc: "Fixes chats that are missing messages or only show the newest one. Also stops chat from breaking when you have a lot of Roblox tabs open",
		requires: "!general.hideChat",
		panel: { page: "general", section: "chat", order: 30 },
	}),
	chatSearch: toggle({
		default: true,
		label: "Search Messages",
		desc: "Adds a search button to chats that searches the whole conversation",
		requires: "!general.hideChat",
		panel: { page: "general", section: "chat", order: 40 },
	}),

	// Roblox experiment overrides, edited on the Experiments page.
	experiments: hidden({ default: "" }),

	syncSettings: toggle({
		default: true,
		label: "Sync Settings",
		desc: "Syncs your settings to other browsers signed in to the same Firefox or Chrome account. They also come back after a reinstall. Recorded activity isn't synced",
		panel: { page: "backup", order: 10 },
	}),
})
