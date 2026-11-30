import { isRecord, listOf, str } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

/** A protobuf Timestamp: capitalised fields, and the int64 Seconds arrives as a string. */
export interface VoiceTimestamp {
	Seconds: string | number
	Nanos?: string | number
}

/** An internal API. */
export interface VoiceSettingsResponse {
	/** Weighs every other field. */
	isVoiceEnabled: boolean
	isUserOptIn: boolean
	isUserEligible: boolean
	/** Only worth offering the opt in when this is true. */
	isVerifiedForVoice?: boolean
	/** Whether verifying would actually grant voice. */
	canVerifyAgeForVoice?: boolean
	isBanned: boolean
	bannedUntil: VoiceTimestamp | string | null
	/** Undocumented, and absent from the published schema. */
	banReason?: number
	/** Roblox.Platform.Voice.UserPermissionDenialReasons, 0 when enabled. */
	denialReason?: number
	isOptInDisabled?: boolean
	hasEverOpted?: boolean
}

export interface ChatMessage {
	id: string
	content: string | null
	sender_user_id: number
	created_at: string
	type: string
	is_deleted?: boolean
}

export interface ChatPage {
	messages: ChatMessage[]
	/** "" at the end. */
	next: string
}

const readMessage = (item: unknown): ChatMessage | null =>
	isRecord(item)
		? {
				id: String(item["id"]),
				content: typeof item["content"] === "string" ? item["content"] : null,
				sender_user_id: Number(item["sender_user_id"]),
				created_at: String(item["created_at"]),
				type: String(item["type"]),
				is_deleted: item["is_deleted"] === true,
			}
		: null

export const readChatPage = (json: unknown): ChatPage | null => {
	const messages = listOf(json, "messages", readMessage)
	return messages && isRecord(json) ? { messages, next: str(json["next_cursor"]) ?? "" } : null
}

const readVoiceSettings = (json: unknown): VoiceSettingsResponse | null =>
	isRecord(json) && typeof json["isVoiceEnabled"] === "boolean"
		? (json as unknown as VoiceSettingsResponse)
		: null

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

	/** Whether you have voice chat, and why not. */
	voiceSettings: defineEndpoint({
		url: () => "https://voice.roblox.com/v1/settings",
		parse: readVoiceSettings,
	}),
}
