import { isId, isOneOf, isRecord } from "@/platform/pageInput"

// create.roblox.com asks for 2-step verification in a www.roblox.com frame, where Bitwarden's
// Firefox passkey shim refuses any request (it wants a frame that is same origin with the top).
// That frame hands its passkey request to the top page, which may use rpId roblox.com too.

export const CHALLENGE_ORIGIN = "https://www.roblox.com"
export const CREATOR_HUB_ORIGIN = "https://create.roblox.com"
export const RP_ID = "roblox.com"
/** The one message the top page sends the frame, with the port. */
export const PORT_MESSAGE = "btr-passkey-port"

const CHALLENGE_PATH = "/challenge/cdn/hybrid"
const CHALLENGE_TYPE = "twostepverification"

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
const MAX_TIMEOUT = 10 * 60 * 1000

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

/** An assertion as plain data in the credential's own shape, for the port. */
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

export type FrameMessage = { readonly kind: "get"; readonly id: number; readonly publicKey: PasskeyRequest }

export type TopMessage =
	| { readonly kind: "result"; readonly id: number; readonly credential: PlainCredential }
	| { readonly kind: "error"; readonly id: number; readonly name: PasskeyErrorName }

/** The visible 2-step verification frame create.roblox.com adds, by its address. */
export const isChallengeFrameUrl = (src: string): boolean => {
	try {
		const url = new URL(src)
		return (
			url.origin === CHALLENGE_ORIGIN &&
			url.pathname === CHALLENGE_PATH &&
			url.searchParams.get("generic-challenge-type") === CHALLENGE_TYPE
		)
	} catch {
		return false
	}
}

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
 * Checks a request's publicKey options and copies only what a roblox.com sign-in uses. Fields
 * Roblox's server adds (status, errorMessage) and extensions are dropped; a missing rpId is
 * refused, as in the frame it would mean www.roblox.com, which create.roblox.com can't ask for.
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

export const parseFrameMessage = (value: unknown): FrameMessage | null => {
	if (!isRecord(value) || value["kind"] !== "get" || !isId(value["id"])) {
		return null
	}

	const publicKey = parsePasskeyRequest(value["publicKey"])
	return publicKey && { kind: "get", id: value["id"], publicKey }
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
	const userHandle = handle == null ? null : toBuffer(handle, 0, 64)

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

const base64url = (buffer: ArrayBuffer) => {
	const bytes = new Uint8Array(buffer)
	let binary = ""

	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i] as number)
	}

	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

/** Global constructors, which Node (the unit tests) lacks. */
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
	const { clientDataJSON, authenticatorData, signature, userHandle } = response

	const credential = {
		...plain,
		response,
		getClientExtensionResults: () => ({}),
		toJSON: () => ({
			id: plain.id,
			rawId: base64url(plain.rawId),
			type: plain.type,
			authenticatorAttachment: plain.authenticatorAttachment,
			response: {
				clientDataJSON: base64url(clientDataJSON),
				authenticatorData: base64url(authenticatorData),
				signature: base64url(signature),
				userHandle: userHandle && base64url(userHandle),
			},
			clientExtensionResults: {},
		}),
	}

	// Own fields shadow the prototypes' getters; the prototypes are only for instanceof.
	const responseProto = prototypeOf("AuthenticatorAssertionResponse")
	const credentialProto = prototypeOf("PublicKeyCredential")

	if (responseProto && credentialProto) {
		Object.setPrototypeOf(response, responseProto)
		Object.setPrototypeOf(credential, credentialProto)
	}

	return credential as unknown as PublicKeyCredential
}

/** The options the top page passes to credentials.get, from a checked request. */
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
