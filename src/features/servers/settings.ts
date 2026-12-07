import { choice, defineSettings, hidden, toggle } from "@/platform/settings/declare"

export const serverSettings = defineSettings("gamedetails", {
	addServerPager: toggle(true),
	showServerRegion: choice(["none", "ping", "region", "both", "combined"], "none"),
	serverTools: toggle(true),
	serverList: toggle(true),
	privateServerGrid: toggle(false),
	pinPrivateServers: toggle(true),
	// Private server ids pinned to the top of the list, as a JSON list.
	pinnedPrivateServers: hidden({ default: "" }),
	serverUptime: toggle(true),
	serverVersion: toggle(true),
	fullServerId: toggle(true),
	fullServerIndicators: toggle(true),
	serverPerformance: toggle(true),
	miscIndicators: toggle(true),
	serverAddress: toggle(false),
	whatAmIJoining: toggle(true),
	joiningAlwaysLookUp: toggle(true),
	joiningCloseOnBackground: toggle(true),
	regionPlay: toggle(true),
	// What Play in a Region looks for: "" for none, a country code, or "US/Los Angeles".
	preferredRegion: hidden({ default: "" }),
	serverFilters: toggle(true),
	privateServerTools: toggle(true),
	// Off by default: it changes a server's settings on Roblox without a click.
	autoFriendsAllowed: toggle(false),
	hidePrivateServers: toggle(false),
	// Private server ids hidden from the list, as a JSON list.
	hiddenPrivateServers: hidden({ default: "" }),
})
