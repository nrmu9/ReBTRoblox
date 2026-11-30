import { field, isId, listOf, readCount } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const MESSAGES = "https://privatemessages.roblox.com/v1/messages"

export type MessageTab = "Inbox" | "Sent" | "Archive"

export interface MessagePage {
	collection: { id: number; isRead: boolean }[]
	totalPages: number
}

export const readMessagePage = (json: unknown): MessagePage | null => {
	const collection = listOf(json, "collection", (message) => {
		const id = field(message, "id")
		return isId(id) ? { id, isRead: field(message, "isRead") === true } : null
	})
	const totalPages = field(json, "totalPages")

	return collection
		? { collection, totalPages: Number.isSafeInteger(totalPages) ? (totalPages as number) : 0 }
		: null
}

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
