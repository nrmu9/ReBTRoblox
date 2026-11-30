import { isRecord } from "@/api/check"
import { defineEndpoint, ignoreBody } from "@/api/endpoint"
import type { PrivacyKey } from "@/features/privacy/options"

const USER_SETTINGS = "https://apis.roblox.com/user-settings-api/v1/user-settings"

export const account = {
	/** Your privacy settings and the options each one has. */
	privacyOptions: defineEndpoint({
		url: () => `${USER_SETTINGS}/settings-and-options`,
		parse: (json) => (isRecord(json) ? json : null),
	}),

	setPrivacy: defineEndpoint({
		method: "POST",
		write: true,
		what: "change a privacy setting",
		url: () => USER_SETTINGS,
		body: (p: { key: PrivacyKey; value: string }) => ({ [p.key]: p.value }),
		parse: ignoreBody,
	}),

	/** A page of the people you blocked, under `data`, as Roblox sent it. */
	blocked: defineEndpoint({
		url: () => "https://apis.roblox.com/user-blocking-api/v1/users/get-blocked-users",
		query: (p: { cursor?: string }) => ({ count: 50, cursor: p.cursor || null }),
		parse: (json) => (isRecord(json) ? json : null),
	}),

	unblock: defineEndpoint({
		method: "POST",
		write: true,
		what: "unblock someone",
		url: (p: { userId: number }) =>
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
		parse: (json) => (isRecord(json) ? json : null),
	}),
}
