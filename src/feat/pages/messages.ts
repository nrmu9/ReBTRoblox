import type { Feature } from "@/core/features/define"
import { messagesLayoutFeature } from "@/feat/messages/layout"
import { markAllAsReadFeature } from "@/feat/messages/markAllAsRead"
import { pageJumpFeature } from "@/feat/messages/pageJump"

// Messages pages, run from js/pages/messages.js; each list starts in order.

export const messages = [
	messagesLayoutFeature,
	markAllAsReadFeature,
	pageJumpFeature,
] as const satisfies readonly Feature<string, "messages">[]
