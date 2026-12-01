import { choice, defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const serverSettings = defineSettings("gamedetails", {
	addServerPager: toggle({
		default: true,
		label: "Paged Server List",
		desc: "Splits the server list into pages",
		panel: { page: "gamedetails", order: 90 },
	}),
	showServerRegion: choice({
		default: "none",
		options: [
			["none", "Off"],
			["ping", "Ping"],
			["region", "Region"],
			["both", "Ping and region"],
			["combined", "Country only"],
		],
		label: "Server Info",
		desc: "Shows each server's ping or location",
		panel: { page: "gamedetails", order: 100 },
	}),
	serverTools: toggle({
		default: true,
		label: "Server Tools",
		desc: "Adds a button to join the smallest server. When Server Info shows regions, you can also filter by region",
		panel: { page: "gamedetails", order: 110 },
	}),
	serverList: toggle({
		default: true,
		label: "Server List Modifications",
		desc: "Adds more to the server list, including Servers My Friends Are In and private servers. Regions are under Server Info",
		panel: { page: "gamedetails", order: 120 },
	}),
	privateServerGrid: toggle({
		default: false,
		label: "Private Server Grid",
		desc: "Shows private servers as a grid of cards",
		requires: "gamedetails.serverList",
		panel: { page: "gamedetails", order: 130 },
	}),
	pinPrivateServers: toggle({
		default: true,
		label: "Pin Private Servers",
		desc: "Adds a button to keep a private server at the top of the list",
		requires: "gamedetails.serverList",
		panel: { page: "gamedetails", order: 140 },
	}),
	// Private server ids pinned to the top of the list, as a JSON list.
	pinnedPrivateServers: hidden({ default: "" }),
	serverUptime: toggle({
		default: true,
		label: "Server Uptime",
		desc: "Shows how long each server has been running",
		requires: "gamedetails.serverList",
		panel: { page: "gamedetails", order: 150 },
	}),
	serverVersion: toggle({
		default: true,
		label: "Server Version",
		desc: "Shows which version of the game each server runs, and marks the latest and oldest",
		requires: "gamedetails.serverList",
		panel: { page: "gamedetails", order: 160 },
	}),
	fullServerId: toggle({
		default: true,
		label: "Show the Entire Server ID",
		desc: "Shows the whole ID rather than part of it. Your friends' servers stay hidden until you point at them",
		requires: "gamedetails.serverList",
		panel: { page: "gamedetails", order: 170 },
	}),
	fullServerIndicators: toggle({
		default: true,
		label: "Full Server Indicators",
		desc: "Marks servers that are full, and their Join button",
		requires: "gamedetails.serverList",
		panel: { page: "gamedetails", order: 180 },
	}),
	serverPerformance: toggle({
		default: true,
		label: "Server Performance",
		desc: "Shows how smoothly each server runs, from its frame rate",
		requires: "gamedetails.serverList",
		panel: { page: "gamedetails", order: 190 },
	}),
	miscIndicators: toggle({
		default: true,
		label: "Unjoinable Server Indicators",
		desc: "Marks servers you can't join, such as private ones, ones that shut down, or a game you have to buy",
		requires: "gamedetails.serverList",
		panel: { page: "gamedetails", order: 200 },
	}),
	serverAddress: toggle({
		default: false,
		label: "Datacenter ID and Server IP",
		desc: "Shows the datacenter and IP address of each server",
		requires: "gamedetails.serverList",
		panel: { page: "gamedetails", order: 210 },
	}),
	whatAmIJoining: toggle({
		default: true,
		label: "What Am I Joining",
		desc: "When you join a game, shows the server's ID, region, version and uptime in Roblox's dialog, and whether it's a private server",
		requires: "none",
		panel: { page: "gamedetails", order: 220 },
	}),
	joiningAlwaysLookUp: toggle({
		default: true,
		label: "Always Get Server Info",
		desc: "Asks Roblox about the server when it isn't known yet. For a plain Play, Roblox now and then picks a different server",
		requires: "gamedetails.whatAmIJoining",
		panel: { page: "gamedetails", order: 230 },
	}),
	joiningCloseOnBackground: toggle({
		default: true,
		label: "Close by Clicking the Background",
		desc: "Clicking outside the dialog closes it",
		requires: "gamedetails.whatAmIJoining",
		panel: { page: "gamedetails", order: 240 },
	}),
	regionPlay: toggle({
		default: true,
		label: "Play in a Region",
		desc: "Adds a button next to Play that finds a server with room in the region you choose and joins it",
		panel: { page: "gamedetails", order: 310 },
	}),
	// What Play in a Region looks for: "" for none, a country code, or "US/Los Angeles".
	preferredRegion: hidden({ default: "" }),
	serverFilters: toggle({
		default: true,
		label: "Uptime and Version Filters",
		desc: "Filters and sorts the server list by uptime and game version. Needs Server Uptime or Server Version",
		requires: "gamedetails.serverList",
		// Beside the two rows it filters by, not under Play in a Region.
		panel: { page: "gamedetails", order: 165 },
	}),
	privateServerTools: toggle({
		default: true,
		label: "Private Server Tools",
		desc: "Adds a menu to your own private servers to copy the link, make a new link, or allow friends",
		panel: { page: "gamedetails", order: 360 },
	}),
	// Off by default: it changes a server's settings on Roblox without a click.
	autoFriendsAllowed: toggle({
		default: false,
		label: "Allow Friends on New Private Servers",
		desc: "Turns on Friends Allowed for private servers you make from a game page",
		panel: { page: "gamedetails", order: 370 },
	}),
	hidePrivateServers: toggle({
		default: false,
		label: "Hide Private Servers",
		desc: "Adds a button to hide other people's private servers you don't use",
		panel: { page: "gamedetails", order: 380 },
	}),
	// Private server ids hidden from the list, as a JSON list.
	hiddenPrivateServers: hidden({ default: "" }),
})
