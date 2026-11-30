import type { Feature } from "@/core/features/define"
import { adjustAccessoriesFeature } from "@/feat/adjustAccessories"
import { fullRangeBodyColorsFeature } from "@/feat/avatar/bodyColors"
import { avatarHooksFeature, stickyAvatarFeature } from "@/feat/avatar/editorHooks"
import { inventorySearchFeature } from "@/feat/avatar/inventorySearch"

// Avatar editor pages, run from js/pages/avatar.js; each list starts in order.

export const avatar = [
	avatarHooksFeature,
	adjustAccessoriesFeature,
	fullRangeBodyColorsFeature,
	inventorySearchFeature,
	stickyAvatarFeature,
] as const satisfies readonly Feature<string, "avatar">[]
