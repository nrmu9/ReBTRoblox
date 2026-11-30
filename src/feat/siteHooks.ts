import { defineFeature } from "@/core/features/define"

// Page world only: site-wide hooks into Roblox's own scripts, which read their settings per call.

export const reactFriendsFeature = defineFeature({
	id: "reactFriends",
	pages: "www",
	page: { name: "initReactFriends" },
})

export const hideFriendActivityFeature = defineFeature({
	id: "hideFriendActivity",
	settings: "home.hideFriendActivity",
	pages: "www",
	page: { name: "hideFriendActivity", eager: true },
})

export const removeAccessoryLimitsFeature = defineFeature({
	id: "removeAccessoryLimits",
	settings: "avatar.removeAccessoryLimits",
	pages: "www",
	page: { name: "removeAccessoryLimits", eager: true },
})

// Not eager: it queries the DOM, which is empty at document_start.
export const fixChatMessagesFeature = defineFeature({
	id: "fixChatMessages",
	settings: "general.fixChatMessages",
	pages: "www",
	page: { name: "fixChatMessages" },
})

export const createWebpackHookFeature = defineFeature({
	id: "createWebpackHook",
	settings: "create.enabled",
	pages: "create",
	page: { name: "webpackHook", eager: true },
})
