import { test } from "node:test"
import assert from "node:assert/strict"
import {
	isChallengeFrameUrl,
	parseFrameMessage,
	parseGetOptions,
	toCredential,
	toErrorName,
	toPlainCredential,
	toRequestOptions,
} from "@/features/creatorHubPasskeys/protocol"

const bytes = (...values: number[]) => new Uint8Array(values).buffer
const filled = (length: number, value = 7) => new Uint8Array(length).fill(value).buffer
const list = (buffer: ArrayBuffer | null) => (buffer ? [...new Uint8Array(buffer)] : null)

const FRAME =
	"https://www.roblox.com/challenge/cdn/hybrid?challenge-type=generic&dark-mode=true&barista-mode=true" +
	"&generic-challenge-type=twostepverification&generic-challenge-id=abc&challenge-metadata-json=%7B%7D&origin=create"

/** What Roblox's challenge passes to credentials.get, after its own formatCredentialRequestWeb. */
const robloxOptions = () => ({
	publicKey: {
		challenge: filled(32),
		rpId: "roblox.com",
		timeout: 60000,
		userVerification: "preferred",
		allowCredentials: [{ type: "public-key", id: bytes(1, 2, 3), transports: ["internal", "hybrid"] }],
		extensions: { appid: "https://evil.example" },
		status: "ok",
		errorMessage: "",
	},
})

test("only Roblox's visible 2-step frame address counts", () => {
	assert.ok(isChallengeFrameUrl(FRAME))
	assert.ok(!isChallengeFrameUrl(FRAME.replace("www.roblox.com", "web.roblox.com")))
	assert.ok(!isChallengeFrameUrl(FRAME.replace("https:", "http:")))
	assert.ok(!isChallengeFrameUrl(FRAME.replace("www.roblox.com", "www.roblox.com.evil.example")))
	assert.ok(!isChallengeFrameUrl(FRAME.replace("/challenge/cdn/hybrid", "/challenge/cdn/other")))
	assert.ok(!isChallengeFrameUrl(FRAME.replace("twostepverification", "captcha")))
	assert.ok(
		!isChallengeFrameUrl(
			"https://create.roblox.com/challenge/cdn/hybrid?generic-challenge-type=twostepverification",
		),
	)
	assert.ok(!isChallengeFrameUrl("not a url"))
})

test("a Roblox sign-in request is copied without the extras", () => {
	const options = robloxOptions()
	const request = parseGetOptions(options)

	assert.ok(request)
	assert.equal(request.rpId, "roblox.com")
	assert.equal(request.timeout, 60000)
	assert.equal(request.userVerification, "preferred")
	assert.deepEqual(list(request.challenge), new Array(32).fill(7))
	assert.ok(request.challenge !== options.publicKey.challenge)
	assert.deepEqual(Object.keys(request).toSorted(), [
		"allowCredentials",
		"challenge",
		"rpId",
		"timeout",
		"userVerification",
	])
	assert.deepEqual(list(request.allowCredentials[0]?.id ?? null), [1, 2, 3])
	assert.deepEqual(request.allowCredentials[0]?.transports, ["internal", "hybrid"])
})

test("views are read at their offset", () => {
	const backing = new Uint8Array(64).fill(9)
	backing.set(new Array(20).fill(5), 10)
	const options = robloxOptions()
	const request = parseGetOptions({
		publicKey: { ...options.publicKey, challenge: backing.subarray(10, 30), allowCredentials: [] },
	})

	assert.deepEqual(list(request?.challenge ?? null), new Array(20).fill(5))
})

test("other relying parties and other kinds of call fall through", () => {
	const { publicKey } = robloxOptions()

	for (const rpId of [undefined, "www.roblox.com", "create.roblox.com", "evil.example", "Roblox.com"]) {
		assert.equal(parseGetOptions({ publicKey: { ...publicKey, rpId } }), null, String(rpId))
	}

	assert.equal(parseGetOptions({ publicKey, mediation: "conditional" }), null)
	assert.equal(parseGetOptions({ publicKey, signal: new AbortController().signal }), null)
	assert.equal(parseGetOptions({ password: true }), null)
	assert.equal(parseGetOptions(undefined), null)
	assert.equal(parseGetOptions({ publicKey: { ...publicKey, challenge: "abc" } }), null)
	assert.equal(parseGetOptions({ publicKey: { ...publicKey, challenge: filled(8) } }), null)
	assert.equal(
		parseGetOptions({ publicKey: { ...publicKey, allowCredentials: [{ type: "x", id: bytes(1) }] } }),
		null,
	)
	assert.equal(
		parseGetOptions({ publicKey: { ...publicKey, allowCredentials: [{ type: "public-key", id: "1" }] } }),
		null,
	)
	assert.equal(parseGetOptions({ publicKey: { ...publicKey, allowCredentials: "all" } }), null)
})

test("odd but harmless values are tidied", () => {
	const { publicKey } = robloxOptions()
	const request = parseGetOptions({
		publicKey: {
			...publicKey,
			timeout: 1e12,
			userVerification: "sometimes",
			allowCredentials: [{ type: "public-key", id: bytes(4), transports: ["usb", "carrier-pigeon"] }],
		},
	})

	assert.equal(request?.timeout, 10 * 60 * 1000)
	assert.equal(request?.userVerification, undefined)
	assert.deepEqual(request?.allowCredentials[0]?.transports, ["usb"])
	assert.deepEqual(
		parseGetOptions({ publicKey: { ...publicKey, allowCredentials: null } })?.allowCredentials,
		[],
	)
})

test("the top page only serves get messages it can check", () => {
	const { publicKey } = robloxOptions()

	assert.ok(parseFrameMessage({ kind: "get", id: 1, publicKey }))
	assert.equal(parseFrameMessage({ kind: "create", id: 1, publicKey }), null)
	assert.equal(parseFrameMessage({ kind: "get", id: 0, publicKey }), null)
	assert.equal(
		parseFrameMessage({ kind: "get", id: 1, publicKey: { ...publicKey, rpId: "evil.example" } }),
		null,
	)
	assert.equal(parseFrameMessage("get"), null)

	const options = toRequestOptions(parseFrameMessage({ kind: "get", id: 1, publicKey })!.publicKey)
	assert.deepEqual(Object.keys(options).toSorted(), [
		"allowCredentials",
		"challenge",
		"rpId",
		"timeout",
		"userVerification",
	])
})

/** Like the browser's own credential: everything is a getter on the prototype. */
class NativeLike {
	get id() {
		return "AQID"
	}
	get rawId() {
		return bytes(1, 2, 3)
	}
	get type() {
		return "public-key"
	}
	get authenticatorAttachment() {
		return "cross-platform"
	}
	get response() {
		return {
			clientDataJSON: new TextEncoder().encode('{"type":"webauthn.get"}').buffer,
			authenticatorData: filled(37, 1),
			signature: filled(70, 2),
			userHandle: null,
		}
	}
}

/** Like Bitwarden's: own fields, Uint8Array buffers. */
const bitwardenLike = () => ({
	id: "AQID",
	rawId: bytes(1, 2, 3),
	type: "public-key",
	authenticatorAttachment: "platform",
	response: {
		clientDataJSON: filled(40, 3),
		authenticatorData: new Uint8Array(37).fill(4),
		signature: filled(64, 5),
		userHandle: bytes(9, 9),
	},
	getClientExtensionResults: () => ({}),
})

test("assertions read from the browser or a password manager", () => {
	const native = toPlainCredential(new NativeLike())
	assert.ok(native)
	assert.equal(native.authenticatorAttachment, "cross-platform")
	assert.equal(native.response.userHandle, null)
	assert.deepEqual(list(native.rawId), [1, 2, 3])

	const bitwarden = toPlainCredential(bitwardenLike())
	assert.ok(bitwarden)
	assert.deepEqual(list(bitwarden.response.authenticatorData), new Array(37).fill(4))
	assert.deepEqual(list(bitwarden.response.userHandle), [9, 9])
})

test("malformed assertions are refused", () => {
	const good = bitwardenLike()

	assert.equal(toPlainCredential(null), null)
	assert.equal(toPlainCredential({ ...good, type: "password" }), null)
	assert.equal(toPlainCredential({ ...good, id: "has spaces" }), null)
	assert.equal(toPlainCredential({ ...good, rawId: "AQID" }), null)
	assert.equal(toPlainCredential({ ...good, response: { ...good.response, signature: undefined } }), null)
	assert.equal(
		toPlainCredential({ ...good, response: { ...good.response, authenticatorData: filled(10) } }),
		null,
	)
	assert.equal(toPlainCredential({ ...good, response: { ...good.response, userHandle: "me" } }), null)
	assert.equal(
		toPlainCredential({ ...good, response: { ...good.response, clientDataJSON: filled(70000) } }),
		null,
	)
})

/** As Roblox's challenge encodes each field: base64url of new Uint8Array(field). */
const base64url = (buffer: unknown) =>
	btoa(String.fromCharCode(...new Uint8Array(buffer as ArrayBuffer)))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "")

test("the frame gets back a credential Roblox's challenge can format", () => {
	// Through the port, as structured clone sends it.
	const plain = structuredClone(toPlainCredential(bitwardenLike()))
	const credential = toCredential(plain)
	assert.ok(credential)

	// Roblox's formatCredentialAuthenticationResponseWeb reads exactly these.
	const { response } = credential as unknown as { response: Record<string, unknown> }
	const formatted = {
		id: credential.id,
		rawId: base64url(credential.rawId),
		type: credential.type,
		response: {
			authenticatorData: base64url(response["authenticatorData"]),
			clientDataJSON: base64url(response["clientDataJSON"]),
			signature: base64url(response["signature"]),
			userHandle: base64url(response["userHandle"]),
		},
	}

	assert.deepEqual(formatted, {
		id: "AQID",
		rawId: "AQID",
		type: "public-key",
		response: {
			authenticatorData: base64url(new Uint8Array(37).fill(4)),
			clientDataJSON: base64url(filled(40, 3)),
			signature: base64url(filled(64, 5)),
			userHandle: "CQk",
		},
	})

	assert.deepEqual(credential.getClientExtensionResults(), {})
	assert.equal(credential.authenticatorAttachment, "platform")
	assert.deepEqual(credential.toJSON(), {
		id: "AQID",
		rawId: "AQID",
		type: "public-key",
		authenticatorAttachment: "platform",
		response: {
			clientDataJSON: base64url(filled(40, 3)),
			authenticatorData: base64url(new Uint8Array(37).fill(4)),
			signature: base64url(filled(64, 5)),
			userHandle: "CQk",
		},
		clientExtensionResults: {},
	})

	// No user handle: Roblox's new Uint8Array(null) gives "", as with the browser's own credential.
	const anonymous = toCredential(toPlainCredential(new NativeLike()))
	const handle = (anonymous as unknown as { response: { userHandle: null } }).response.userHandle
	assert.equal(handle, null)
	assert.equal(new Uint8Array(handle as unknown as ArrayBuffer).length, 0)
})

test("errors keep known names only", () => {
	assert.equal(toErrorName({ name: "AbortError" }), "AbortError")
	assert.equal(toErrorName("SecurityError"), "SecurityError")
	assert.equal(toErrorName(new Error("x")), "NotAllowedError")
	assert.equal(toErrorName({ name: "<img src=x>" }), "NotAllowedError")
	assert.equal(toErrorName(undefined), "NotAllowedError")
})
