import { storage } from "@/platform/extensionStorage"
import { isRecord } from "@/api/check"
import { api, orNull } from "@/api"
import { contentScript } from "@/platform/messaging"
import {
	compareFriendList,
	compareRequests,
	noteOwnAction,
	onFriendshipChanged,
} from "@/features/activity/friends"
import { recordPresences } from "@/features/activity/presence"
import { setLiveSince } from "@/features/activity/presenceDb"
import { repeatedPush } from "@/features/activity/requestStep"
import { SETTINGS } from "@/platform/settings"
import { friendListOf, getPresences } from "@/api/helpers"
import { toUserId, type UserId } from "@/api/ids"

// Chrome won't send Roblox cookies on an extension's websocket, so MV3 relies on Roblox tabs.

const ENDPOINT = "wss://realtime-signalr.roblox.com/userhub"
const USE_SOCKET = !__MV3__

// Pushes that only signal a change. Roblox's site reads neither, so any message counts.
const SIGNALS: Record<string, "assetOwnershipChangedAt" | "voiceChangedAt"> = {
	AvatarAssetOwnershipNotifications: "assetOwnershipChangedAt",
	VoiceNotifications: "voiceChangedAt",
}
// SignalR's json protocol ends every message with this.
const SEPARATOR = "\u001e"
const PING_INTERVAL = 15e3
// Roblox pings every 15 seconds too, so this much silence means the connection died.
const SILENCE_LIMIT = 40e3

let socket: WebSocket | null = null
let lastMessage = 0
let attempts = 0
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let ownUserId: UserId | null = null

const enabled = () => SETTINGS.get("profile.lastSeen") && SETTINGS.get("profile.liveTracking")

const send = (message: object) => socket?.send(JSON.stringify(message) + SEPARATOR)

const signedInAs = () => orNull(api.users.authenticated())

/** The connection only pushes changes, so where everyone stands is read on open. */
const recordFriends = async () => {
	const me = await signedInAs()

	if (!me?.id) {
		return
	}

	ownUserId = me.id

	const list = await friendListOf(me.id)

	if (!list) {
		return
	}

	recordPresences(await getPresences(list.ids))

	if (SETTINGS.get("profile.friendLog")) {
		await compareFriendList(me.id, { list, isOwn: true, before: undefined, total: null })
		await compareRequests(me.id)
	}
}

const onPresenceChanged = async (notifications: unknown[]) => {
	const presences: unknown[] = []
	const starts: Record<number, number> = {}
	const missing: UserId[] = []

	for (const notification of notifications) {
		const userId = isRecord(notification) ? notification["UserId"] : null

		if (
			!isRecord(notification) ||
			notification["Type"] !== "PresenceChanged" ||
			typeof userId !== "number" ||
			!Number.isSafeInteger(userId)
		) {
			continue
		}

		const report = notification["PresenceReport"]
		const type = isRecord(report) ? report["userPresenceType"] : null

		// Going offline starts now, not when the last session did.
		starts[userId] =
			typeof type === "number" && type > 0
				? Date.parse(String(notification["SessionStarted"])) || Date.now()
				: Date.now()

		if (isRecord(report)) {
			presences.push({ ...report, userId: report["userId"] ?? userId })
		} else {
			// Some changes leave the report out, and Roblox's pages ask for it.
			missing.push(toUserId(userId))
		}
	}

	if (missing.length) {
		presences.push(...(await getPresences(missing)))
	}

	recordPresences(presences, starts)
}

const isAbout = (notification: unknown, userId: UserId) => {
	const args: unknown = isRecord(notification) ? notification["EventArgs"] : null
	return isRecord(args) && (args["UserId1"] === userId || args["UserId2"] === userId)
}

/** Switching accounts keeps this running, so one about neither side asks again who is signed in. */
const passOn = async (notifications: unknown[]) => {
	for (const notification of notifications) {
		if (!ownUserId || !isAbout(notification, ownUserId)) {
			ownUserId = (await signedInAs())?.id ?? ownUserId
		}

		if (ownUserId) {
			void onFriendshipChanged(ownUserId, notification)
		}
	}
}

const onMessage = (message: unknown) => {
	if (!isRecord(message)) {
		return
	}

	if (message["type"] === 1 && message["target"] === "subscriptionStatus") {
		// Signed in and listening. Where everyone stands is read first, and later changes count as live.
		attempts = 0
		recordFriends()
			.catch((err) => console.warn("[btr] could not read friends' presence", err))
			.finally(() => socket && setLiveSince(Date.now()))
	} else if (message["type"] === 1 && message["target"] === "notification") {
		const args = message["arguments"]
		const [namespace, detail]: unknown[] = Array.isArray(args) ? args : []
		const signal = typeof namespace === "string" ? SIGNALS[namespace] : undefined

		if (namespace === "PresenceBulkNotifications") {
			try {
				const notifications: unknown = JSON.parse(String(detail))
				void onPresenceChanged(Array.isArray(notifications) ? notifications : [notifications])
			} catch {}
		} else if (signal) {
			void storage.set(signal, Date.now())
		} else if (namespace === "FriendshipNotifications" && SETTINGS.get("profile.friendLog")) {
			try {
				const notifications: unknown = JSON.parse(String(detail))
				void passOn(Array.isArray(notifications) ? notifications : [notifications])
			} catch {}
		}
	} else if (message["type"] === 7) {
		// The server is closing the connection so it can be opened again.
		socket?.close()
	}
}

const scheduleReconnect = () => {
	clearTimeout(reconnectTimer)

	if (!enabled()) {
		return
	}

	// Jittered, so a restarted browser doesn't reconnect on the same beat as Roblox's tabs.
	const delay = Math.min(2e3 * 2 ** attempts, 300e3) * (1 + Math.random() / 2)
	attempts++
	reconnectTimer = setTimeout(connect, delay)
}

let connecting = false

const connect = async () => {
	if (!USE_SOCKET || socket || connecting || !enabled()) {
		return
	}

	clearTimeout(reconnectTimer)

	// Roblox refuses the socket with a console error when signed out, so this waits for a sign-in.
	connecting = true
	const me = await signedInAs()
	connecting = false

	if (!me?.id) {
		scheduleReconnect()
		return
	}

	if (socket || !enabled()) {
		return
	}

	const ws = new WebSocket(ENDPOINT)
	socket = ws
	lastMessage = Date.now()

	ws.onopen = () => send({ protocol: "json", version: 1 })

	ws.onmessage = (ev: MessageEvent<unknown>) => {
		lastMessage = Date.now()

		for (const part of String(ev.data).split(SEPARATOR)) {
			if (part) {
				try {
					onMessage(JSON.parse(part))
				} catch {}
			}
		}
	}

	ws.onclose = () => {
		if (socket === ws) {
			socket = null
			setLiveSince(null)
			scheduleReconnect()
		}
	}
}

const disconnect = () => {
	clearTimeout(reconnectTimer)

	const ws = socket
	socket = null
	setLiveSince(null)
	ws?.close()
}

// Pings keep the connection, and Chrome's service worker, alive.
setInterval(() => {
	if (!socket || socket.readyState !== WebSocket.OPEN) {
		return
	}

	if (Date.now() - lastMessage > SILENCE_LIMIT) {
		socket.close()
	} else {
		send({ type: 6 })
	}
}, PING_INTERVAL)

// Every open Roblox tab passes on the same push, so one seen lately is dropped.
const relayed = new Map<string, number>()

// Relayed from a Roblox tab's own connection, for when the background has none.
contentScript.listen("friendshipLive", async (notifications) => {
	// A message can wake the worker before its settings are read.
	await new Promise<void>((resolve) => SETTINGS.load(resolve))

	if ((USE_SOCKET && socket) || !SETTINGS.get("profile.friendLog")) {
		return
	}

	const fresh = notifications.filter((notification) => {
		const args: unknown = isRecord(notification) ? notification["EventArgs"] : null
		const users = isRecord(args) ? `${args["UserId1"]}:${args["UserId2"]}` : ""
		const type: unknown = isRecord(notification) ? notification["Type"] : null
		return !repeatedPush(relayed, `${String(type)}:${users}`, Date.now())
	})

	await passOn(fresh)
})

// Friend actions taken in any tab, so the log can tell the user's own from the other person's.
contentScript.listen("ownFriendAction", ({ otherId, action }) => noteOwnAction(otherId, action))

SETTINGS.load(() => {
	void connect()

	SETTINGS.onChange(() => {
		if (enabled()) {
			void connect()
		} else {
			disconnect()
		}
	})
})
