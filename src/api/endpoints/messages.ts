import { asId, asInt, bool, list, opt, readCount, shape } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const MESSAGES = "https://privatemessages.roblox.com/v1/messages"

export type MessageTab = "Inbox" | "Sent" | "Archive"

export interface MessagePage {
	collection: { id: number; isRead: boolean }[]
	totalPages: number
}

export const readMessagePage: (json: unknown) => MessagePage | null = shape({
	collection: list(shape({ id: asId, isRead: opt(bool, false) })),
	totalPages: opt(asInt, 0),
})

export const messages = {
	/** One numbered page of a tab, read fresh as messages are being marked. */
	page: defineEndpoint({
		url: () => MESSAGES,
		query: (p: { pageNumber: number; pageSize?: number; tab?: MessageTab }) => ({
			pageSize: p.pageSize ?? 20,
			messageTab: p.tab ?? "Inbox",
			pageNumber: p.pageNumber,
		}),
		cache: "no-store",
		parse: readMessagePage,
	}),

	unreadCount: defineEndpoint({
		url: () => `${MESSAGES}/unread/count`,
		cache: "no-store",
		parse: readCount,
	}),
}
