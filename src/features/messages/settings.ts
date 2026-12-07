import { choice, defineSettings, toggle } from "@/platform/settings/declare"
import { MESSAGES_TABS } from "@/features/site/defaultTabs"

export const messageSettings = defineSettings("messages", {
	enabled: toggle(true),
	markAllAsRead: toggle(true),
	pageJump: toggle(true),
	defaultTab: choice(
		MESSAGES_TABS.map(([value]) => value),
		"none",
	),
})
