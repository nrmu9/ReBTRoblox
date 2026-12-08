import type { Feature } from "@/runtime/define"
import { adjustAccessoriesFeature } from "@/features/avatar/adjustAccessories"
import { fullRangeBodyColorsFeature } from "@/features/avatar/bodyColors"
import { avatarHooksFeature, stickyAvatarFeature } from "@/features/avatar/editorHooks"
import { inventorySearchFeature } from "@/features/avatar/inventorySearch"

// Avatar editor pages, run from js/pages/avatar.js. Each list starts in order.

export const avatar = [
	avatarHooksFeature,
	adjustAccessoriesFeature,
	fullRangeBodyColorsFeature,
	inventorySearchFeature,
	stickyAvatarFeature,
] as const satisfies readonly Feature<string, "avatar">[]
