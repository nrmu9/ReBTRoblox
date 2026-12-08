import { test } from "node:test"
import assert from "node:assert/strict"
import {
	base64url,
	frameTheme,
	isAssertionFor,
	isChallengeFrameUrl,
	isFrameSender,
	parseAnswer,
	parseFocusMessage,
	parseGetMessage,
	parseGetOptions,
	parseWireCredential,
	parseWireRequest,
	popupTheme,
	popupToken,
	popupUrl,
	toCredential,
	toErrorName,
	toPlainCredential,
	toRequestOptions,
	toWireCredential,
	toWireRequest,
	type PasskeyRequest,
	type WireCredential,
} from "@/features/creatorHubPasskeys/protocol"
import {
	createBroker,
	SIGNED_CLOSE_DELAY,
	type BrokerHost,
	type BrokerPort,
	type Popup,
} from "@/features/creatorHubPasskeys/broker"
import { POPUP_SIZE, popupPosition } from "@/features/creatorHubPasskeys/placement"

const bytes = (...values: number[]) => new Uint8Array(values).buffer
const filled = (length: number, value = 7) => new Uint8Array(length).fill(value).buffer
const list = (buffer: ArrayBuffer | null) => (buffer ? [...new Uint8Array(buffer)] : null)

const FRAME =
	"https://www.roblox.com/challenge/cdn/hybrid?challenge-type=generic&dark-mode=true&barista-mode=true" +
	"&generic-challenge-type=twostepverification&generic-challenge-id=abc&challenge-metadata-json=%7B%7D&origin=create"
const TOKEN = "0123456789abcdef0123456789abcdef"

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

const robloxRequest = (): PasskeyRequest => parseGetOptions(robloxOptions())!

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
	assert.ok(!isChallengeFrameUrl(undefined))
})

test("the popup's address carries a token, and only that address does", () => {
	assert.equal(popupUrl(TOKEN), `https://www.roblox.com/challenge/cdn/hybrid#btr-passkey=${TOKEN}`)
	assert.equal(popupToken(popupUrl(TOKEN)), TOKEN)
	assert.equal(popupToken(popupUrl(TOKEN).replace("www.", "web.")), null)
	assert.equal(popupToken(popupUrl(TOKEN).replace("#", "?x=1#")), null)
	assert.equal(popupToken(popupUrl(TOKEN).replace("hybrid", "other")), null)
	assert.equal(popupToken(popupUrl(TOKEN.slice(1))), null)
	assert.equal(popupToken(popupUrl(TOKEN.toUpperCase())), null)
	assert.equal(popupToken(`${popupUrl(TOKEN)}&more`), null)
	assert.equal(popupToken(FRAME), null)
	assert.equal(popupToken("https://www.roblox.com/home"), null)
})

test("the popup follows the Creator Hub's theme, as its 2-step frame was told", () => {
	assert.equal(frameTheme(FRAME), "dark")
	assert.equal(frameTheme(FRAME.replace("dark-mode=true", "dark-mode=false")), "light")
	assert.equal(frameTheme(FRAME.replace("dark-mode=true", "dark-mode=1")), null)
	assert.equal(frameTheme(FRAME.replace("dark-mode=true&", "")), null)
	assert.equal(frameTheme("not a url"), null)

	const dark = popupUrl(TOKEN, "dark")
	assert.equal(dark, `https://www.roblox.com/challenge/cdn/hybrid#btr-passkey=${TOKEN}&theme=dark`)
	assert.equal(popupToken(dark), TOKEN)
	assert.equal(popupTheme(dark), "dark")
	assert.equal(popupTheme(popupUrl(TOKEN, "light")), "light")
	assert.equal(popupTheme(popupUrl(TOKEN)), null)
	assert.equal(popupToken(dark.replace("dark", "blue")), null)
	assert.equal(popupTheme(dark.replace("dark", "blue")), null)
	assert.equal(popupToken(`${dark}&theme=light`), null)
	assert.equal(popupTheme(dark.replace("www.", "web.")), null)
})

test("the popup sits over the Creator Hub's window, a little above the middle", () => {
	const size = { width: 380, height: 290 }
	const opener = { left: 100, top: 50, width: 1400, height: 1000 }
	const screen = { left: 0, top: 0, width: 1920, height: 1040 }

	assert.deepEqual(popupPosition(size, opener, screen), { left: 610, top: 334 })
	assert.deepEqual(popupPosition(size, opener, null), { left: 610, top: 334 })
	// A maximised Windows window reaches a few pixels past the screen.
	assert.deepEqual(popupPosition(size, { left: -8, top: -8, width: 1936, height: 1056 }, screen), {
		left: 770,
		top: 298,
	})
})

test("the popup never opens off the screen or outside a window it can't see past", () => {
	const size = { width: 380, height: 290 }
	const screen = { left: 0, top: 0, width: 1920, height: 1040 }

	// Hanging off the screen's bottom right: kept inside the work area.
	assert.deepEqual(popupPosition(size, { left: 1500, top: 800, width: 600, height: 400 }, screen), {
		left: 1540,
		top: 750,
	})
	assert.deepEqual(popupPosition(size, { left: -100, top: -50, width: 300, height: 300 }, screen), {
		left: 0,
		top: 0,
	})
	// On another screen (left of the primary): kept inside the window, not pulled to the primary one.
	assert.deepEqual(popupPosition(size, { left: -1600, top: 100, width: 1200, height: 800 }, screen), {
		left: -1190,
		top: 304,
	})
	// Narrower than the popup there: its left edge wins.
	assert.deepEqual(popupPosition(size, { left: -1600, top: 100, width: 300, height: 800 }, screen), {
		left: -1600,
		top: 304,
	})
	// Bounds windows.get didn't give: the browser places it.
	assert.equal(popupPosition(size, { left: 0, top: 0, width: 800 }, screen), null)
	assert.equal(popupPosition(size, { left: 0, top: Number.NaN, width: 800, height: 600 }, screen), null)
	assert.equal(popupPosition(size, { left: 0, top: 0, width: 0, height: 600 }, screen), null)
	assert.equal(popupPosition(size, undefined, screen), null)
	assert.equal(POPUP_SIZE.width <= 400 && POPUP_SIZE.height <= 300, true)
})

test("a port counts as the 2-step frame only inside a Creator Hub tab", () => {
	const good = {
		frameId: 3,
		url: FRAME,
		tab: { id: 7, url: "https://create.roblox.com/dashboard/creations" },
	}

	assert.ok(isFrameSender(good))
	assert.ok(!isFrameSender({ ...good, frameId: 0 }))
	assert.ok(!isFrameSender({ ...good, frameId: undefined }))
	assert.ok(!isFrameSender({ ...good, url: FRAME.replace("twostepverification", "captcha") }))
	assert.ok(!isFrameSender({ ...good, url: popupUrl(TOKEN) }))
	assert.ok(!isFrameSender({ ...good, tab: { id: 7, url: "https://www.roblox.com/home" } }))
	assert.ok(!isFrameSender({ ...good, tab: { id: 7, url: "https://create.roblox.com.evil.example/" } }))
	assert.ok(!isFrameSender({ ...good, tab: { url: good.tab.url } }))
	assert.ok(!isFrameSender({ ...good, tab: undefined }))
	assert.ok(!isFrameSender(undefined))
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
	backing.set(new Array<number>(20).fill(5), 10)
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

test("requests cross as JSON and are checked again on the other side", () => {
	const wire = JSON.parse(JSON.stringify(toWireRequest(robloxRequest()))) as unknown
	const request = parseWireRequest(wire)

	assert.ok(request)
	assert.deepEqual(list(request.challenge), new Array(32).fill(7))
	assert.deepEqual(list(request.allowCredentials[0]?.id ?? null), [1, 2, 3])
	assert.deepEqual(toWireRequest(request), wire)

	const valid = toWireRequest(robloxRequest())
	assert.equal(parseWireRequest({ ...valid, rpId: "evil.example" }), null)
	assert.equal(parseWireRequest({ ...valid, challenge: "not base64!" }), null)
	assert.equal(parseWireRequest({ ...valid, challenge: base64url(filled(8)) }), null)
	assert.equal(parseWireRequest({ ...valid, challenge: "A".repeat(5000) }), null)
	assert.equal(parseWireRequest({ ...valid, allowCredentials: [{ type: "public-key", id: 5 }] }), null)
	assert.equal(
		parseWireRequest({ ...valid, allowCredentials: new Array(65).fill(valid.allowCredentials[0]) }),
		null,
	)

	assert.ok(parseGetMessage({ kind: "get", id: 1, request: valid }))
	assert.equal(parseGetMessage({ kind: "create", id: 1, request: valid }), null)
	assert.equal(parseGetMessage({ kind: "get", id: 0, request: valid }), null)
	assert.equal(parseGetMessage({ kind: "get", id: 1, request: { ...valid, rpId: "evil.example" } }), null)
	assert.equal(parseGetMessage("get"), null)

	const options = toRequestOptions(parseGetMessage({ kind: "get", id: 1, request: valid })!.request)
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
const bitwardenLike = (clientData: ArrayBuffer = filled(40, 3)) => ({
	id: "AQID",
	rawId: bytes(1, 2, 3),
	type: "public-key",
	authenticatorAttachment: "platform",
	response: {
		clientDataJSON: clientData,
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

test("assertions cross as JSON, malformed ones don't", () => {
	const wire = toWireCredential(toPlainCredential(bitwardenLike())!)
	const back = parseWireCredential(JSON.parse(JSON.stringify(wire)))

	assert.ok(back)
	assert.deepEqual(list(back.response.userHandle), [9, 9])
	assert.deepEqual(toWireCredential(back), wire)
	assert.equal(parseWireCredential({ ...wire, response: { ...wire.response, userHandle: "!!" } }), null)
	assert.equal(parseWireCredential({ ...wire, response: { ...wire.response, signature: 5 } }), null)
	assert.equal(
		parseWireCredential({
			...wire,
			response: { ...wire.response, authenticatorData: base64url(filled(10)) },
		}),
		null,
	)
	assert.equal(parseWireCredential({ ...wire, rawId: "" }), null)
	assert.equal(parseWireCredential({ ...wire, response: null }), null)
	assert.equal(
		parseWireCredential({ ...wire, response: { ...wire.response, userHandle: null } })?.response
			.userHandle,
		null,
	)

	assert.deepEqual(parseAnswer({ kind: "error", id: 2, name: "AbortError" }), { id: 2, name: "AbortError" })
	assert.deepEqual(parseAnswer({ kind: "error", id: 2, name: "<b>" }), { id: 2, name: "NotAllowedError" })
	assert.equal(parseAnswer({ kind: "result", id: 2, credential: { ...wire, id: "a b" } }), null)
	assert.equal(parseAnswer({ kind: "result", id: -1, credential: wire }), null)
})

/** As Roblox's challenge encodes each field: base64url of new Uint8Array(field). */
const robloxBase64url = (buffer: unknown) =>
	btoa(String.fromCharCode(...new Uint8Array(buffer as ArrayBuffer)))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "")

test("the frame gets back a credential Roblox's challenge can format", () => {
	// Through the background as JSON, as Chrome's messaging sends it.
	const plain = parseWireCredential(
		JSON.parse(JSON.stringify(toWireCredential(toPlainCredential(bitwardenLike())!))),
	)
	const credential = toCredential(plain)
	assert.ok(credential)

	// Roblox's formatCredentialAuthenticationResponseWeb reads exactly these.
	const { response } = credential as unknown as { response: Record<string, unknown> }
	const formatted = {
		id: credential.id,
		rawId: robloxBase64url(credential.rawId),
		type: credential.type,
		response: {
			authenticatorData: robloxBase64url(response["authenticatorData"]),
			clientDataJSON: robloxBase64url(response["clientDataJSON"]),
			signature: robloxBase64url(response["signature"]),
			userHandle: robloxBase64url(response["userHandle"]),
		},
	}

	assert.deepEqual(formatted, {
		id: "AQID",
		rawId: "AQID",
		type: "public-key",
		response: {
			authenticatorData: robloxBase64url(new Uint8Array(37).fill(4)),
			clientDataJSON: robloxBase64url(filled(40, 3)),
			signature: robloxBase64url(filled(64, 5)),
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
			clientDataJSON: robloxBase64url(filled(40, 3)),
			authenticatorData: robloxBase64url(new Uint8Array(37).fill(4)),
			signature: robloxBase64url(filled(64, 5)),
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
	assert.equal(toErrorName(new DOMException("x", "AbortError")), "AbortError")
	assert.equal(toErrorName({ name: "<img src=x>" }), "NotAllowedError")
	assert.equal(toErrorName(undefined), "NotAllowedError")
})

const clientData = (fields: Record<string, unknown>, request = robloxRequest()) =>
	new TextEncoder().encode(
		JSON.stringify({
			type: "webauthn.get",
			challenge: base64url(request.challenge),
			origin: "https://www.roblox.com",
			crossOrigin: false,
			...fields,
		}),
	).buffer

/** A Bitwarden-like assertion as the popup would send it. */
const signed = (fields: Record<string, unknown> = {}): WireCredential =>
	toWireCredential(toPlainCredential(bitwardenLike(clientData(fields)))!)

test("only an assertion for this challenge, made at www.roblox.com, is passed on", () => {
	const request = robloxRequest()
	const check = (fields: Record<string, unknown>) =>
		isAssertionFor(parseWireCredential(signed(fields))!, request)

	assert.ok(check({}))
	assert.ok(check({ crossOrigin: undefined }))
	assert.ok(!check({ origin: "https://create.roblox.com" }))
	assert.ok(!check({ crossOrigin: true }))
	assert.ok(!check({ type: "webauthn.create" }))
	assert.ok(!check({ challenge: base64url(filled(32, 8)) }))
	assert.ok(!isAssertionFor(toPlainCredential(bitwardenLike())!, request))
})

// The broker, with ports and a host that record what happens.

class FakePort implements BrokerPort {
	readonly sent: Record<string, unknown>[] = []
	disconnected = false
	private readonly messageListeners: ((message: unknown) => void)[] = []
	private readonly disconnectListeners: (() => void)[] = []

	readonly onMessage = {
		addListener: (fn: (message: unknown) => void) => void this.messageListeners.push(fn),
	}
	readonly onDisconnect = { addListener: (fn: () => void) => void this.disconnectListeners.push(fn) }

	constructor(readonly sender: BrokerPort["sender"]) {}

	postMessage(message: unknown) {
		if (this.disconnected) {
			throw new Error("disconnected")
		}

		this.sent.push(JSON.parse(JSON.stringify(message)) as Record<string, unknown>)
	}

	disconnect() {
		this.disconnected = true
	}

	/** A message from the other end. */
	receive(message: unknown) {
		for (const fn of this.messageListeners) {
			fn(JSON.parse(JSON.stringify(message)))
		}
	}

	/** The other end went away. */
	close() {
		this.disconnected = true

		for (const fn of this.disconnectListeners) {
			fn()
		}
	}

	last() {
		return this.sent.at(-1)
	}
}

const CREATOR_HUB = "https://create.roblox.com/dashboard/creations"
const POPUP: Popup = { windowId: 50, tabId: 51 }

const settle = async () => {
	for (let i = 0; i < 10; i++) {
		await new Promise((resolve) => setTimeout(resolve, 0))
	}
}

const setup = () => {
	const state = {
		on: true,
		showing: true,
		popup: POPUP as Popup | null,
		opened: [] as { url: string; windowId: number | undefined }[],
		closed: [] as number[],
		focused: [] as number[],
		timers: [] as { ms: number; run(): void; cleared: boolean }[],
	}

	const host: BrokerHost = {
		isOn: async () => state.on,
		isFrameShowing: async (tabId) => state.showing && tabId === 7,
		openPopup: async (url, opener) => {
			state.opened.push({ url, windowId: opener.windowId })
			return state.popup
		},
		closePopup: (windowId) => void state.closed.push(windowId),
		focusPopup: (windowId) => void state.focused.push(windowId),
		after: (ms, run) => {
			const timer = { ms, run, cleared: false }
			state.timers.push(timer)
			return () => (timer.cleared = true)
		},
	}

	const broker = createBroker(host)

	const frame = async (sender: BrokerPort["sender"] = {}) => {
		const port = new FakePort({
			frameId: 3,
			url: FRAME,
			tab: { id: 7, url: CREATOR_HUB, windowId: 1 },
			...sender,
		})
		broker.onFramePort(port)
		await settle()
		return port
	}

	const ask = async (port: FakePort, id = 1, request = toWireRequest(robloxRequest())) => {
		port.receive({ kind: "get", id, request })
		await settle()
	}

	const token = () => popupToken(state.opened.at(-1)?.url)

	const popup = async (sender: BrokerPort["sender"] = {}, ready = token()) => {
		const port = new FakePort({
			frameId: 0,
			url: state.opened.at(-1)?.url ?? "",
			tab: { id: POPUP.tabId },
			...sender,
		})
		broker.onPopupPort(port)
		port.receive({ kind: "ready", token: ready })
		await settle()
		return port
	}

	return { state, broker, frame, ask, popup }
}

test("the background arms only a 2-step frame in a Creator Hub tab, with the setting on", async () => {
	const { state, frame } = setup()

	assert.deepEqual((await frame()).sent, [{ kind: "armed" }])

	for (const sender of [
		{ frameId: 0 },
		{ url: FRAME.replace("twostepverification", "captcha") },
		{ tab: { id: 7, url: "https://www.roblox.com/home" } },
		{ tab: undefined },
	]) {
		const port = await frame(sender)
		assert.ok(port.disconnected, JSON.stringify(sender))
		assert.deepEqual(port.sent, [])
	}

	state.on = false
	const off = await frame()
	assert.ok(off.disconnected)
	assert.deepEqual(off.sent, [])
})

test("a request is signed in the popup and the assertion goes back to the frame", async () => {
	const { state, frame, ask, popup } = setup()
	const port = await frame()
	await ask(port, 4)

	assert.equal(state.opened.length, 1)
	assert.equal(state.opened[0]?.windowId, 1)
	assert.ok(
		/^https:\/\/www\.roblox\.com\/challenge\/cdn\/hybrid#btr-passkey=[0-9a-f]{32}&theme=dark$/.test(
			state.opened[0]?.url ?? "",
		),
	)
	assert.equal(state.timers[0]?.ms, 60000)
	assert.deepEqual(port.last(), { kind: "opened", id: 4 })

	const signer = await popup()
	assert.deepEqual(signer.sent, [{ kind: "sign", request: toWireRequest(robloxRequest()) }])

	signer.receive({ kind: "result", credential: signed() })
	await settle()

	// The frame hears at once. The popup shows its check mark a moment, then closes.
	assert.deepEqual(port.last(), { kind: "result", id: 4, credential: signed() })
	assert.ok(state.timers[0]?.cleared)
	assert.deepEqual(state.closed, [])
	assert.equal(state.timers[1]?.ms, SIGNED_CLOSE_DELAY)
	state.timers[1]?.run()
	assert.deepEqual(state.closed, [POPUP.windowId])

	// Done: a late answer changes nothing, and the next request opens a new popup with a new token.
	const before = port.sent.length
	signer.receive({ kind: "error", name: "AbortError" })
	await ask(port, 5)
	assert.deepEqual(port.sent.slice(before), [{ kind: "opened", id: 5 }])
	assert.equal(state.opened.length, 2)
	assert.ok(state.opened[0]?.url !== state.opened[1]?.url)
})

test("each popup token opens the request once, and only in the popup's own tab", async () => {
	const { state, frame, ask, popup } = setup()
	const port = await frame()
	await ask(port)

	const strangers = [
		await popup({ tab: { id: 99 } }),
		await popup({ frameId: 2 }),
		await popup({ url: popupUrl("f".repeat(32)) }),
		// The right token, but not the address with the theme the popup was opened on.
		await popup({ url: popupUrl(popupToken(state.opened[0]?.url) ?? "") }),
		await popup({}, "f".repeat(32)),
	]

	for (const stranger of strangers) {
		assert.ok(stranger.disconnected)
		assert.deepEqual(stranger.sent, [])
	}

	const signer = await popup()
	assert.equal(signer.last()?.["kind"], "sign")
	const second = await popup()
	assert.ok(second.disconnected)
	assert.deepEqual(second.sent, [])

	// A stranger's answer is ignored. The request still waits for the real popup.
	strangers[0]?.receive({ kind: "result", credential: signed() })
	await settle()
	assert.deepEqual(port.sent, [{ kind: "armed" }, { kind: "opened", id: 1 }])
	assert.deepEqual(state.closed, [])
})

test("only the frame that asked can bring its popup to the front", async () => {
	const { state, frame, ask, popup } = setup()
	const port = await frame()
	const other = await frame({ frameId: 9 })

	// Nothing open yet.
	port.receive({ kind: "focus", id: 1 })
	assert.deepEqual(state.focused, [])

	await ask(port, 3)
	other.receive({ kind: "focus", id: 3 })
	port.receive({ kind: "focus", id: 2 })
	port.receive({ kind: "focus", id: "3" })
	port.receive({ kind: "focus" })
	assert.deepEqual(state.focused, [])

	port.receive({ kind: "focus", id: 3 })
	assert.deepEqual(state.focused, [POPUP.windowId])

	// Done: its popup is on its way out.
	;(await popup()).receive({ kind: "result", credential: signed() })
	await settle()
	port.receive({ kind: "focus", id: 3 })
	assert.deepEqual(state.focused, [POPUP.windowId])

	assert.equal(parseFocusMessage({ kind: "focus", id: 3 }), 3)
	assert.equal(parseFocusMessage({ kind: "focus", id: 0 }), null)
	assert.equal(parseFocusMessage({ kind: "get", id: 3 }), null)
})

test("the frame hears when the popup is up, and only then", async () => {
	const { state, frame, ask } = setup()
	const port = await frame()

	state.popup = null
	await ask(port, 1)
	assert.deepEqual(port.sent.slice(1), [{ kind: "error", id: 1, name: "NotAllowedError" }])

	state.popup = POPUP
	state.showing = false
	await ask(port, 2)
	assert.deepEqual(port.sent.slice(2), [{ kind: "error", id: 2, name: "NotAllowedError" }])
})

test("closing the popup refuses the request, so Roblox offers to try again", async () => {
	const { state, broker, frame, ask, popup } = setup()
	const port = await frame()
	await ask(port, 2)
	const signer = await popup()

	broker.onWindowRemoved(12345)
	assert.deepEqual(port.last(), { kind: "opened", id: 2 })

	broker.onWindowRemoved(POPUP.windowId)
	assert.deepEqual(port.last(), { kind: "error", id: 2, name: "NotAllowedError" })
	assert.ok(state.timers[0]?.cleared)

	signer.receive({ kind: "result", credential: signed() })
	await settle()
	assert.equal(port.sent.length, 3)
})

test("a popup that navigates away or fails refuses the request and closes", async () => {
	const { state, frame, ask, popup } = setup()
	const port = await frame()
	await ask(port, 1)
	;(await popup()).close()

	assert.deepEqual(port.last(), { kind: "error", id: 1, name: "NotAllowedError" })
	assert.deepEqual(state.closed, [POPUP.windowId])

	await ask(port, 2)
	;(await popup()).receive({ kind: "error", name: "AbortError" })
	await settle()
	assert.deepEqual(port.last(), { kind: "error", id: 2, name: "AbortError" })

	await ask(port, 3)
	;(await popup()).receive({ kind: "error", name: "<script>" })
	await settle()
	assert.deepEqual(port.last(), { kind: "error", id: 3, name: "NotAllowedError" })
})

test("assertions for another challenge or origin are refused", async () => {
	const { frame, ask, popup } = setup()
	const port = await frame()

	for (const [id, fields] of [
		[1, { origin: "https://create.roblox.com" }],
		[2, { challenge: base64url(filled(32, 1)) }],
	] as const) {
		await ask(port, id)
		;(await popup()).receive({ kind: "result", credential: signed(fields) })
		await settle()
		assert.deepEqual(port.last(), { kind: "error", id, name: "NotAllowedError" })
	}
})

test("a request times out with the options' timeout, capped", async () => {
	const { state, frame, ask } = setup()
	const port = await frame()
	const { timeout: _, ...untimed } = toWireRequest(robloxRequest())

	await ask(port, 1, { ...untimed, timeout: 9e9 })
	assert.equal(state.timers[0]?.ms, 10 * 60 * 1000)
	state.timers[0]?.run()
	assert.deepEqual(port.last(), { kind: "error", id: 1, name: "NotAllowedError" })
	assert.deepEqual(state.closed, [POPUP.windowId])

	await ask(port, 2, untimed)
	assert.equal(state.timers[1]?.ms, 5 * 60 * 1000)
})

test("one request at a time, only while the frame shows and the setting is on", async () => {
	const { state, frame, ask } = setup()
	const port = await frame()
	const other = await frame({ frameId: 9 })

	await ask(port, 1)
	await ask(port, 2)
	await ask(other, 1)
	assert.deepEqual(port.last(), { kind: "error", id: 2, name: "NotAllowedError" })
	assert.deepEqual(other.last(), { kind: "error", id: 1, name: "NotAllowedError" })
	assert.equal(state.opened.length, 1)

	// The frame goes away: its popup closes, and nobody is answered.
	port.close()
	assert.deepEqual(state.closed, [POPUP.windowId])

	state.showing = false
	await ask(other, 2)
	assert.deepEqual(other.last(), { kind: "error", id: 2, name: "NotAllowedError" })

	state.showing = true
	state.on = false
	await ask(other, 3)
	assert.deepEqual(other.last(), { kind: "error", id: 3, name: "NotAllowedError" })
	assert.equal(state.opened.length, 1)

	state.on = true
	state.popup = null
	await ask(other, 4)
	assert.deepEqual(other.last(), { kind: "error", id: 4, name: "NotAllowedError" })
})

test("a frame that leaves while the popup opens still gets it closed", async () => {
	const closed: number[] = []
	let release!: () => void
	const opening = new Promise<void>((resolve) => (release = resolve))
	const broker = createBroker({
		isOn: async () => true,
		isFrameShowing: async () => true,
		openPopup: async () => {
			await opening
			return POPUP
		},
		closePopup: (windowId) => void closed.push(windowId),
		focusPopup: () => {},
		after: () => () => {},
	})

	const late = new FakePort({ frameId: 3, url: FRAME, tab: { id: 7, url: CREATOR_HUB } })
	broker.onFramePort(late)
	await settle()
	late.receive({ kind: "get", id: 1, request: toWireRequest(robloxRequest()) })
	await settle()
	late.close()
	release()
	await settle()

	assert.deepEqual(closed, [POPUP.windowId])
	assert.deepEqual(late.sent, [{ kind: "armed" }])
})
