import type { Feature } from "@/runtime/define"
import { messagesLayoutFeature } from "@/features/messages/layout"
import { markAllAsReadFeature } from "@/features/messages/markAllAsRead"
import { pageJumpFeature } from "@/features/messages/pageJump"

// Messages pages, run from js/pages/messages.js. Each list starts in order.

export const messages = [
	messagesLayoutFeature,
	markAllAsReadFeature,
	pageJumpFeature,
] as const satisfies readonly Feature<string, "messages">[]
