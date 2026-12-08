import { dict, list, opt, shape, str, type Read } from "@/api/check"
import { defineEndpoint, ignoreBody } from "@/api/endpoint"
import type { PrivacyKey } from "@/features/privacy/options"
import { looseUserId, type UserId } from "@/api/ids"

const readPrivacySetting = shape({
	currentValue: str,
	options: opt(list(shape({ option: shape({ optionValue: str }), requirement: opt(str) })), []),
})

export type PrivacySetting = Read<typeof readPrivacySetting>

const readBlockedPage = shape({
	// Roblox has sent the list in either form.
	data: opt(
		shape({
			blockedUsers: opt(list(shape({ blockedUserId: looseUserId }))),
			blockedUserIds: opt(list(looseUserId)),
			cursor: opt(str, ""),
		}),
		{ cursor: "" },
	),
})

export type BlockedPage = Read<typeof readBlockedPage>

const USER_SETTINGS = "https://apis.roblox.com/user-settings-api/v1/user-settings"

export const account = {
	privacyOptions: defineEndpoint({
		url: () => `${USER_SETTINGS}/settings-and-options`,
		parse: dict(readPrivacySetting),
	}),

	setPrivacy: defineEndpoint({
		method: "POST",
		write: true,
		what: "change a privacy setting",
		url: () => USER_SETTINGS,
		body: (p: { key: PrivacyKey; value: string }) => ({ [p.key]: p.value }),
		parse: ignoreBody,
	}),

	blocked: defineEndpoint({
		url: () => "https://apis.roblox.com/user-blocking-api/v1/users/get-blocked-users",
		query: (p: { cursor?: string }) => ({ count: 50, cursor: p.cursor || null }),
		parse: readBlockedPage,
	}),

	unblock: defineEndpoint({
		method: "POST",
		write: true,
		what: "unblock someone",
		url: (p: { userId: UserId }) =>
			`https://apis.roblox.com/user-blocking-api/v1/users/${p.userId}/unblock-user`,
		parse: ignoreBody,
	}),

	markMessagesRead: defineEndpoint({
		method: "POST",
		write: true,
		what: "mark messages as read",
		url: () => "https://privatemessages.roblox.com/v1/messages/mark-read",
		body: (p: { messageIds: readonly number[] }) => ({ messageIds: p.messageIds }),
		cache: "no-store",
		// Any record is an answer. What it holds isn't read.
		parse: shape({}),
	}),
}
