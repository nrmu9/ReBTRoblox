import { dict, list, opt, present, shape, str, type Read } from "@/api/check"
import { defineEndpoint, ignoreBody } from "@/api/endpoint"
import type { PrivacyKey } from "@/features/privacy/options"
import { looseUserId, type UserId } from "@/api/ids"

const readPrivacySetting = shape({
	currentValue: str,
	options: opt(
		list(
			shape({
				option: shape({ optionValue: str }),
				requirement: opt(str),
				// The v2 subset lists what each value needs instead.
				requiredActions: opt(list(present)),
			}),
		),
		[],
	),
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

	// Newer settings, like who can see your bio, are only here.
	privacyOptionsSubset: defineEndpoint({
		url: () => "https://apis.roblox.com/user-settings-api/v2/user-settings/settings-and-options-subset",
		parse: dict(readPrivacySetting),
	}),

	setPrivacy: defineEndpoint({
		method: "POST",
		write: true,
		what: "change a privacy setting",
		// v1 answers 200 for the newer settings but leaves them unchanged.
		url: (p: { key: PrivacyKey; value: string; v2?: boolean }) =>
			p.v2 ? USER_SETTINGS.replace("/v1/", "/v2/") : USER_SETTINGS,
		body: (p: { key: PrivacyKey; value: string; v2?: boolean }) => ({ [p.key]: p.value }),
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
