import { defineSettings, toggle } from "@/platform/settings/declare"

export const avatarSettings = defineSettings("avatar", {
	enabled: toggle(true),
	removeAccessoryLimits: toggle(true),
	removeLayeredLimits: toggle(true),
	fullRangeBodyColors: toggle(true),
	adjustAccessories: toggle(true),
	ignoreR6Warning: toggle(false),
	inventorySearch: toggle(true),
	stickyPreview: toggle(true),
})
