import { defineSettingsText, optionLabels } from "@/platform/settings/text"
import { messageSettings } from "@/features/messages/settings"
import { MESSAGES_TABS } from "@/features/site/defaultTabs"

export const messageSettingsText = defineSettingsText(messageSettings, {
	enabled: {
		label: "Inbox features",
		desc: "Turns on ReBTRoblox's changes to your inbox",
		panel: { page: "messages", master: true },
	},
	markAllAsRead: {
		label: "Mark All as Read",
		desc: "Adds a button to mark all messages as read",
		panel: { page: "messages", order: 10 },
	},
	pageJump: {
		label: "Jump to Page",
		desc: "Lets you type a page number to jump to it",
		panel: { page: "messages", order: 20 },
	},
	defaultTab: {
		options: optionLabels(MESSAGES_TABS),
		label: "Default Tab",
		desc: "Which tab your messages open on, from the sidebar or any link that doesn't pick one",
		panel: { page: "messages", order: 30 },
	},
})
