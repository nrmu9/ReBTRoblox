import { defineSettings, toggle } from "@/platform/settings/declare"

export const messageSettings = defineSettings("messages", {
	enabled: toggle({
		default: true,
		label: "Inbox features",
		desc: "Turns on ReBTRoblox's changes to your inbox",
		panel: { page: "messages", master: true },
	}),
	markAllAsRead: toggle({
		default: true,
		label: "Mark All as Read",
		desc: "Adds a button to mark all messages as read",
		panel: { page: "messages", order: 10 },
	}),
	pageJump: toggle({
		default: true,
		label: "Jump to Page",
		desc: "Lets you type a page number to jump to it",
		panel: { page: "messages", order: 20 },
	}),
})
