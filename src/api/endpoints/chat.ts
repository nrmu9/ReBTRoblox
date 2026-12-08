import { asInt, bool, list, num, opt, shape, str, type Read, type Reader } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import { looseUserId } from "@/api/ids"

/** An int64 sent as a string or a number. */
const int64: Reader<string | number> = (value) => str(value) ?? num(value)

/** A protobuf Timestamp with capitalised fields. */
const readVoiceTimestamp = shape({ Seconds: int64, Nanos: opt(int64) })

export type VoiceTimestamp = Read<typeof readVoiceTimestamp>

const banEnd: Reader<VoiceTimestamp | string> = (value) => str(value) ?? readVoiceTimestamp(value)

/** From an internal API. isVoiceEnabled weighs every other field. */
const readVoiceSettings = shape({
	isVoiceEnabled: bool,
	isUserOptIn: opt(bool),
	isUserEligible: opt(bool),
	/** The opt in is only worth offering when this is true. */
	isVerifiedForVoice: opt(bool),
	/** Whether verifying would actually grant voice. */
	canVerifyAgeForVoice: opt(bool),
	isBanned: opt(bool, false),
	bannedUntil: opt(banEnd, null),
	/** Undocumented and absent from the published schema. */
	banReason: opt(asInt),
	/** Roblox.Platform.Voice.UserPermissionDenialReasons. 0 when enabled. */
	denialReason: opt(asInt),
	isOptInDisabled: opt(bool),
	hasEverOpted: opt(bool),
})

export type VoiceSettingsResponse = Read<typeof readVoiceSettings>

const readMessage = shape({
	id: str,
	content: opt(str, null),
	sender_user_id: looseUserId,
	created_at: str,
	type: str,
	is_deleted: opt(bool, false),
})

export type ChatMessage = Read<typeof readMessage>

const readChatAnswer = shape({ messages: list(readMessage), next_cursor: opt(str, "") })

export interface ChatPage {
	messages: ChatMessage[]
	/** "" on the last page. */
	next: string
}

export const readChatPage = (json: unknown): ChatPage | null => {
	const page = readChatAnswer(json)
	return page && { messages: page.messages, next: page.next_cursor }
}

export const chat = {
	/** A page of a conversation, newest first. */
	messages: defineEndpoint({
		url: () => "https://apis.roblox.com/platform-chat-api/v1/get-conversation-messages",
		query: (p: { conversationId: string; cursor?: string | null }) => ({
			conversation_id: p.conversationId,
			cursor: p.cursor || null,
		}),
		// Roblox's own chat shares the rate limit, so a refusal is handled by whoever asked.
		retries: 0,
		parse: readChatPage,
	}),

	voiceSettings: defineEndpoint({
		url: () => "https://voice.roblox.com/v1/settings",
		parse: readVoiceSettings,
	}),
}
