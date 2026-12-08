import { isId, isOneOf, isRecord } from "@/platform/pageInput"

// create.roblox.com asks for 2-step verification in a www.roblox.com frame.
// Bitwarden's Firefox passkey shim refuses any request from a frame that isn't same origin with the top.
// The frame's roblox.com passkey requests go to the background instead.
// It signs them in a small top-level www.roblox.com popup, since Roblox's server only takes assertions made at that origin.

export const CHALLENGE_ORIGIN = "https://www.roblox.com"
export const CREATOR_HUB_ORIGIN = "https://create.roblox.com"
export const RP_ID = "roblox.com"

const CHALLENGE_PATH = "/challenge/cdn/hybrid"
const CHALLENGE_TYPE = "twostepverification"

/** runtime.connect names for the challenge frame and the popup. */
export const FRAME_PORT = "btr-passkey-frame"
export const POPUP_PORT = "btr-passkey-popup"
/** What the background asks the create.roblox.com page with tabs.sendMessage. */
export const SHOWING_QUERY = "btr-passkey-showing"

/** Page world and content script events. Each detail is a JSON string, which crosses worlds unchanged. */
export const PASSKEY_EVENTS = {
	get: "btroblox/passkey/get",
	answer: "btroblox/passkey/answer",
	sign: "btroblox/passkey/sign",
	signed: "btroblox/passkey/signed",
} as const

const POPUP_HASH = /^#btr-passkey=([0-9a-f]{32})(?:&theme=(light|dark))?$/

const THEMES = ["light", "dark"] as const
export type Theme = (typeof THEMES)[number]

const USER_VERIFICATION = ["required", "preferred", "discouraged"] as const
const TRANSPORTS = ["usb", "nfc", "ble", "hybrid", "internal"] as const satisfies AuthenticatorTransport[]
const ATTACHMENTS = ["platform", "cross-platform"] as const
const ERROR_NAMES = [
	"NotAllowedError",
	"AbortError",
	"SecurityError",
	"InvalidStateError",
	"NotSupportedError",
	"ConstraintError",
	"UnknownError",
] as const

type UserVerification = (typeof USER_VERIFICATION)[number]
type Transport = (typeof TRANSPORTS)[number]
type Attachment = (typeof ATTACHMENTS)[number]
export type PasskeyErrorName = (typeof ERROR_NAMES)[number]

const MAX_CHALLENGE = 1024
const MAX_CREDENTIAL_ID = 1023
const MAX_ALLOWED = 64
const MAX_BUFFER = 64 * 1024
const MAX_USER_HANDLE = 64
const MAX_DETAIL = 1024 * 1024
export const MAX_TIMEOUT = 10 * 60 * 1000
/** Roblox asks for 5 minutes. A request without a timeout gets the same. */
export const DEFAULT_TIMEOUT = 5 * 60 * 1000

export interface AllowedCredential {
	readonly type: "public-key"
	readonly id: ArrayBuffer
	readonly transports?: Transport[]
}

/** A sign-in request for a roblox.com passkey, and nothing else. */
export interface PasskeyRequest {
	readonly challenge: ArrayBuffer
	readonly rpId: typeof RP_ID
	readonly allowCredentials: AllowedCredential[]
	readonly timeout?: number
	readonly userVerification?: UserVerification
}

/** An assertion as plain data in the credential's own shape. */
export interface PlainCredential {
	readonly id: string
	readonly rawId: ArrayBuffer
	readonly type: "public-key"
	readonly authenticatorAttachment: Attachment | null
	readonly response: {
		readonly clientDataJSON: ArrayBuffer
		readonly authenticatorData: ArrayBuffer
		readonly signature: ArrayBuffer
		readonly userHandle: ArrayBuffer | null
	}
}

/** The same with base64url buffers, since Chrome's runtime messaging and the events are both JSON. */
export interface WireRequest {
	readonly challenge: string
	readonly rpId: typeof RP_ID
	readonly allowCredentials: {
		readonly type: "public-key"
		readonly id: string
		readonly transports?: Transport[]
	}[]
	readonly timeout?: number
	readonly userVerification?: UserVerification
}

export interface WireCredential {
	readonly id: string
	readonly rawId: string
	readonly type: "public-key"
	readonly authenticatorAttachment: Attachment | null
	readonly response: {
		readonly clientDataJSON: string
		readonly authenticatorData: string
		readonly signature: string
		readonly userHandle: string | null
	}
}

/** Frame to background. One request, keyed by an id the frame picks. */
export type GetMessage = { readonly kind: "get"; readonly id: number; readonly request: WireRequest }

/** Frame to background: bring that request's popup to the front. */
export type FocusMessage = { readonly kind: "focus"; readonly id: number }

export type Answer =
	| { readonly kind: "result"; readonly id: number; readonly credential: WireCredential }
	| { readonly kind: "error"; readonly id: number; readonly name: PasskeyErrorName }

/** Background to the frame's content script. "opened" is sent once the request's popup is up. */
export type FrameReply =
	{ readonly kind: "armed" } | { readonly kind: "opened"; readonly id: number } | Answer

/** Popup to background, and back. */
export type PopupMessage =
	| { readonly kind: "ready"; readonly token: string }
	| { readonly kind: "result"; readonly credential: WireCredential }
	| { readonly kind: "error"; readonly name: PasskeyErrorName }

export type PopupReply = { readonly kind: "sign"; readonly request: WireRequest }

const parseUrl = (value: unknown): URL | null => {
	try {
		return typeof value === "string" ? new URL(value) : null
	} catch {
		return null
	}
}

/** The visible 2-step verification frame create.roblox.com adds, by its address. */
export const isChallengeFrameUrl = (src: unknown): boolean => {
	const url = parseUrl(src)
	return (
		url?.origin === CHALLENGE_ORIGIN &&
		url.pathname === CHALLENGE_PATH &&
		url.searchParams.get("generic-challenge-type") === CHALLENGE_TYPE
	)
}

export const isCreatorHubUrl = (value: unknown): boolean => parseUrl(value)?.origin === CREATOR_HUB_ORIGIN

/** The Creator Hub's theme, as it tells its 2-step frame. */
export const frameTheme = (src: unknown): Theme | null => {
	const dark = parseUrl(src)?.searchParams.get("dark-mode")
	return dark === "true" ? "dark" : dark === "false" ? "light" : null
}

/** The popup's page: Roblox's challenge page with no challenge, which shows nothing and asks nothing. */
export const popupUrl = (token: string, theme: Theme | null = null): string =>
	`${CHALLENGE_ORIGIN}${CHALLENGE_PATH}#btr-passkey=${token}${theme ? `&theme=${theme}` : ""}`

const popupHash = (href: unknown): RegExpExecArray | null => {
	const url = parseUrl(href)

	if (url?.origin !== CHALLENGE_ORIGIN || url.pathname !== CHALLENGE_PATH || url.search) {
		return null
	}

	return POPUP_HASH.exec(url.hash)
}

/** The token in a popup's address, or null for any other page. */
export const popupToken = (href: unknown): string | null => popupHash(href)?.[1] ?? null

/** The theme in a popup's address, when the frame gave one. */
export const popupTheme = (href: unknown): Theme | null => {
	const theme = popupHash(href)?.[2]
	return isOneOf(theme, THEMES) ? theme : null
}

interface Sender {
	readonly frameId?: number | undefined
	readonly url?: string | undefined
	readonly tab?: { readonly id?: number | undefined; readonly url?: string | undefined } | undefined
}

/** A port from Roblox's 2-step frame, a subframe of a Creator Hub tab. */
export const isFrameSender = (sender: Sender | undefined): boolean =>
	!!sender &&
	typeof sender.frameId === "number" &&
	sender.frameId > 0 &&
	isChallengeFrameUrl(sender.url) &&
	typeof sender.tab?.id === "number" &&
	sender.tab.id >= 0 &&
	isCreatorHubUrl(sender.tab.url)

/** A copy of an ArrayBuffer or a view's bytes, so neither side keeps the other's memory. */
const toBuffer = (value: unknown, min: number, max: number): ArrayBuffer | null => {
	let bytes: Uint8Array

	if (value instanceof ArrayBuffer) {
		bytes = new Uint8Array(value)
	} else if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) {
		bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
	} else {
		return null
	}

	return bytes.byteLength >= min && bytes.byteLength <= max ? bytes.slice().buffer : null
}

export const base64url = (buffer: ArrayBuffer): string => {
	const bytes = new Uint8Array(buffer)
	let binary = ""

	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i] as number)
	}

	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

const BASE64URL = /^[\w-]*$/

const fromBase64url = (value: unknown, min: number, max: number): ArrayBuffer | null => {
	if (typeof value !== "string" || value.length > Math.ceil((max * 4) / 3) || !BASE64URL.test(value)) {
		return null
	}

	try {
		const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"))
		const bytes = new Uint8Array(binary.length)

		for (let i = 0; i < binary.length; i++) {
			bytes[i] = binary.charCodeAt(i)
		}

		return bytes.length >= min && bytes.length <= max ? bytes.buffer : null
	} catch {
		return null
	}
}

const toAllowed = (value: unknown): AllowedCredential | null => {
	if (!isRecord(value) || value["type"] !== "public-key") {
		return null
	}

	const id = toBuffer(value["id"], 1, MAX_CREDENTIAL_ID)
	const transports = value["transports"]

	if (!id) {
		return null
	}

	if (transports == null) {
		return { type: "public-key", id }
	}

	// Unknown transports are allowed by the spec, so they are left out rather than refused.
	return Array.isArray(transports) && transports.length <= TRANSPORTS.length * 2
		? {
				type: "public-key",
				id,
				transports: transports.filter((transport): transport is Transport =>
					isOneOf(transport, TRANSPORTS),
				),
			}
		: null
}

/**
 * Checks a request's publicKey options and copies only what a roblox.com sign-in uses.
 * Extensions and the status and errorMessage fields Roblox's server adds are dropped.
 * A missing rpId is refused because in the frame it would mean www.roblox.com, which the popup must not be asked for.
 */
export const parsePasskeyRequest = (value: unknown): PasskeyRequest | null => {
	if (!isRecord(value) || value["rpId"] !== RP_ID) {
		return null
	}

	const challenge = toBuffer(value["challenge"], 16, MAX_CHALLENGE)
	const { timeout, userVerification } = value
	const allowCredentials = value["allowCredentials"] ?? []

	if (!challenge || !Array.isArray(allowCredentials) || allowCredentials.length > MAX_ALLOWED) {
		return null
	}

	const allowed = allowCredentials.map(toAllowed)

	if (!allowed.every((entry) => entry !== null)) {
		return null
	}

	return {
		challenge,
		rpId: RP_ID,
		allowCredentials: allowed,
		...(typeof timeout === "number" && timeout > 0 && { timeout: Math.min(timeout, MAX_TIMEOUT) }),
		...(isOneOf(userVerification, USER_VERIFICATION) && { userVerification }),
	}
}

/** The frame's credentials.get options, when they are a plain roblox.com passkey sign-in. */
export const parseGetOptions = (options: unknown): PasskeyRequest | null =>
	isRecord(options) && Object.keys(options).every((key) => key === "publicKey")
		? parsePasskeyRequest(options["publicKey"])
		: null

export const toWireRequest = (request: PasskeyRequest): WireRequest => ({
	challenge: base64url(request.challenge),
	rpId: request.rpId,
	allowCredentials: request.allowCredentials.map((entry) => ({
		type: entry.type,
		id: base64url(entry.id),
		...(entry.transports && { transports: entry.transports }),
	})),
	...(request.timeout !== undefined && { timeout: request.timeout }),
	...(request.userVerification !== undefined && { userVerification: request.userVerification }),
})

export const parseWireRequest = (value: unknown): PasskeyRequest | null => {
	if (!isRecord(value)) {
		return null
	}

	const allowCredentials = value["allowCredentials"]

	return parsePasskeyRequest({
		...value,
		challenge: fromBase64url(value["challenge"], 16, MAX_CHALLENGE),
		allowCredentials:
			Array.isArray(allowCredentials) && allowCredentials.length <= MAX_ALLOWED
				? allowCredentials.map((entry: unknown) =>
						isRecord(entry)
							? { ...entry, id: fromBase64url(entry["id"], 1, MAX_CREDENTIAL_ID) }
							: null,
					)
				: allowCredentials,
	})
}

const BASE64URL_ID = /^[\w-]{1,1400}$/

/** Reads an assertion, whether the browser's or a password manager's look-alike. */
export const toPlainCredential = (credential: unknown): PlainCredential | null => {
	if (!credential || typeof credential !== "object") {
		return null
	}

	const { id, rawId, type, authenticatorAttachment, response } = credential as Record<string, unknown>

	if (
		type !== "public-key" ||
		typeof id !== "string" ||
		!BASE64URL_ID.test(id) ||
		!response ||
		typeof response !== "object"
	) {
		return null
	}

	const fields = response as Record<string, unknown>
	const raw = toBuffer(rawId, 1, MAX_CREDENTIAL_ID)
	const clientDataJSON = toBuffer(fields["clientDataJSON"], 1, MAX_BUFFER)
	const authenticatorData = toBuffer(fields["authenticatorData"], 37, MAX_BUFFER)
	const signature = toBuffer(fields["signature"], 1, MAX_BUFFER)
	const handle = fields["userHandle"]
	const userHandle = handle == null ? null : toBuffer(handle, 0, MAX_USER_HANDLE)

	if (!raw || !clientDataJSON || !authenticatorData || !signature || (handle != null && !userHandle)) {
		return null
	}

	return {
		id,
		rawId: raw,
		type,
		authenticatorAttachment: isOneOf(authenticatorAttachment, ATTACHMENTS)
			? authenticatorAttachment
			: null,
		response: { clientDataJSON, authenticatorData, signature, userHandle },
	}
}

export const toWireCredential = (credential: PlainCredential): WireCredential => {
	const { clientDataJSON, authenticatorData, signature, userHandle } = credential.response

	return {
		id: credential.id,
		rawId: base64url(credential.rawId),
		type: credential.type,
		authenticatorAttachment: credential.authenticatorAttachment,
		response: {
			clientDataJSON: base64url(clientDataJSON),
			authenticatorData: base64url(authenticatorData),
			signature: base64url(signature),
			userHandle: userHandle && base64url(userHandle),
		},
	}
}

export const parseWireCredential = (value: unknown): PlainCredential | null => {
	if (!isRecord(value) || !isRecord(value["response"])) {
		return null
	}

	const response = value["response"]
	const handle = response["userHandle"]

	return toPlainCredential({
		...value,
		rawId: fromBase64url(value["rawId"], 1, MAX_CREDENTIAL_ID),
		response: {
			clientDataJSON: fromBase64url(response["clientDataJSON"], 1, MAX_BUFFER),
			authenticatorData: fromBase64url(response["authenticatorData"], 37, MAX_BUFFER),
			signature: fromBase64url(response["signature"], 1, MAX_BUFFER),
			// An unreadable handle stays a string, which toPlainCredential refuses.
			userHandle: handle == null ? null : (fromBase64url(handle, 0, MAX_USER_HANDLE) ?? handle),
		},
	})
}

/** An assertion for this very challenge, made in a top-level www.roblox.com page. */
export const isAssertionFor = (credential: PlainCredential, request: PasskeyRequest): boolean => {
	try {
		const data: unknown = JSON.parse(new TextDecoder().decode(credential.response.clientDataJSON))

		return (
			isRecord(data) &&
			data["type"] === "webauthn.get" &&
			data["challenge"] === base64url(request.challenge) &&
			data["origin"] === CHALLENGE_ORIGIN &&
			data["crossOrigin"] !== true
		)
	} catch {
		return false
	}
}

/** The request id of a frame's focus message. */
export const parseFocusMessage = (value: unknown): number | null =>
	isRecord(value) && value["kind"] === "focus" && isId(value["id"]) ? value["id"] : null

export const parseGetMessage = (value: unknown): { id: number; request: PasskeyRequest } | null => {
	if (!isRecord(value) || value["kind"] !== "get" || !isId(value["id"])) {
		return null
	}

	const request = parseWireRequest(value["request"])
	return request && { id: value["id"], request }
}

/** Background to the frame, checked again on each side. */
export const parseAnswer = (
	value: unknown,
): { id: number; credential: PlainCredential } | { id: number; name: PasskeyErrorName } | null => {
	if (!isRecord(value) || !isId(value["id"])) {
		return null
	}

	const id = value["id"]

	if (value["kind"] === "error") {
		return { id, name: toErrorName(value["name"]) }
	}

	const credential = value["kind"] === "result" ? parseWireCredential(value["credential"]) : null
	return credential && { id, credential }
}

/** Global constructors, which Node lacks in the unit tests. */
const prototypeOf = (name: "PublicKeyCredential" | "AuthenticatorAssertionResponse"): object | null => {
	const constructor: unknown = (globalThis as Record<string, unknown>)[name]
	return typeof constructor === "function" ? (constructor.prototype as object) : null
}

/** A PublicKeyCredential look-alike for the frame's own code, the way password managers make them. */
export const toCredential = (value: unknown): PublicKeyCredential | null => {
	const plain = toPlainCredential(value)

	if (!plain) {
		return null
	}

	const response = { ...plain.response }

	const credential = {
		...plain,
		response,
		getClientExtensionResults: () => ({}),
		toJSON: () => ({ ...toWireCredential(plain), clientExtensionResults: {} }),
	}

	// Own fields shadow the prototypes' getters. The prototypes are only for instanceof.
	const responseProto = prototypeOf("AuthenticatorAssertionResponse")
	const credentialProto = prototypeOf("PublicKeyCredential")

	if (responseProto && credentialProto) {
		Object.setPrototypeOf(response, responseProto)
		Object.setPrototypeOf(credential, credentialProto)
	}

	return credential as unknown as PublicKeyCredential
}

/** The options the popup passes to credentials.get, from a checked request. */
export const toRequestOptions = (request: PasskeyRequest): PublicKeyCredentialRequestOptions => ({
	challenge: request.challenge,
	rpId: request.rpId,
	allowCredentials: request.allowCredentials.map((entry) => ({
		type: entry.type,
		id: entry.id,
		...(entry.transports && { transports: entry.transports }),
	})),
	...(request.timeout !== undefined && { timeout: request.timeout }),
	...(request.userVerification !== undefined && { userVerification: request.userVerification }),
})

export const toErrorName = (value: unknown): PasskeyErrorName => {
	const name = isRecord(value) ? value["name"] : value
	return isOneOf(name, ERROR_NAMES) ? name : "NotAllowedError"
}

/** A JSON event detail, or null. */
export const readDetail = (event: Event): unknown => {
	const detail: unknown = (event as CustomEvent<unknown>).detail

	try {
		return typeof detail === "string" && detail.length <= MAX_DETAIL ? JSON.parse(detail) : null
	} catch {
		return null
	}
}
