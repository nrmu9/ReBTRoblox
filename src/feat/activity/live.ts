import { STORAGE } from "@/core/env"
import { contentScript } from "@/core/messaging"
import {
	compareFriendList,
	compareRequests,
	noteOwnAction,
	onFriendshipChanged,
} from "@/feat/activity/friends"
import { recordPresences, setLiveSince } from "@/feat/activity/presence"
import { SETTINGS } from "@/feat/settings"
import { friendIdsOf, getPresences } from "@/rbx/requests"

// Chrome won't send Roblox cookies on an extension's websocket, so MV3 relies on Roblox tabs.

const ENDPOINT = "wss://realtime-signalr.roblox.com/userhub"
const USE_SOCKET = !__MV3__

// Pushes that only signal a change; Roblox's site reads neither, so any message counts.
const SIGNALS: Record<string, string> = {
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
let ownUserId: number | null = null

const enabled = () => SETTINGS.get("profile.lastSeen") && SETTINGS.get("profile.liveTracking")

const send = (message: object) => socket?.send(JSON.stringify(message) + SEPARATOR)

const signedInAs = (): Promise<{ id?: number } | null> =>
	fetch("https://users.roblox.com/v1/users/authenticated", { credentials: "include" })
		.then((res) => (res.ok ? res.json() : null))
		.catch(() => null)

/** The connection only pushes changes, so where everyone stands is read on open. */
const recordFriends = async () => {
	const me = await signedInAs()

	if (!me?.id) {
		return
	}

	ownUserId = me.id

	const friendIds = await friendIdsOf(me.id)

	if (!friendIds) {
		return
	}

	recordPresences(await getPresences(friendIds))

	if (SETTINGS.get("profile.friendLog")) {
		await compareFriendList(me.id, friendIds)
		await compareRequests(me.id)
	}
}

const onPresenceChanged = async (notifications: any[]) => {
	const presences: any[] = []
	const starts: Record<number, number> = {}
	const missing: number[] = []

	for (const notification of notifications) {
		if (notification?.Type !== "PresenceChanged" || !Number.isSafeInteger(notification.UserId)) {
			continue
		}

		const report = notification.PresenceReport

		// Going offline starts now, not when the last session did.
		starts[notification.UserId] =
			report?.userPresenceType > 0 ? Date.parse(notification.SessionStarted) || Date.now() : Date.now()

		if (report) {
			presences.push({ ...report, userId: report.userId ?? notification.UserId })
		} else {
			// Some changes leave the report out, and Roblox's pages ask for it.
			missing.push(notification.UserId)
		}
	}

	if (missing.length) {
		presences.push(...(await getPresences(missing)))
	}

	recordPresences(presences, starts)
}

const onMessage = (message: any) => {
	if (message.type === 1 && message.target === "subscriptionStatus") {
		// Signed in and listening: fill in where everyone stands, then count the rest as live.
		attempts = 0
		recordFriends()
			.catch((err) => console.warn("[btr] could not read friends' presence", err))
			.finally(() => socket && setLiveSince(Date.now()))
	} else if (message.type === 1 && message.target === "notification") {
		const [namespace, detail] = message.arguments ?? []

		if (namespace === "PresenceBulkNotifications") {
			try {
				const notifications = JSON.parse(detail)
				void onPresenceChanged(Array.isArray(notifications) ? notifications : [notifications])
			} catch {}
		} else if (SIGNALS[namespace]) {
			STORAGE.set({ [SIGNALS[namespace]]: Date.now() })
		} else if (
			namespace === "FriendshipNotifications" &&
			ownUserId &&
			SETTINGS.get("profile.friendLog")
		) {
			try {
				const notifications = JSON.parse(detail)

				for (const notification of Array.isArray(notifications) ? notifications : [notifications]) {
					void onFriendshipChanged(ownUserId, notification)
				}
			} catch {}
		}
	} else if (message.type === 7) {
		// The server is closing the connection, to be opened again.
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

	// Signed out, Roblox refuses the socket with a console error, so wait for a sign-in.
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

	ws.onmessage = (ev) => {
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

// Relayed from a Roblox tab's own connection, for when the background has none.
contentScript.listen("friendshipLive", async (notifications) => {
	if ((USE_SOCKET && socket) || !SETTINGS.get("profile.friendLog")) {
		return
	}

	ownUserId ??= (await signedInAs())?.id ?? null

	if (ownUserId) {
		for (const notification of notifications) {
			void onFriendshipChanged(ownUserId, notification)
		}
	}
})

// Friend actions taken in any tab, so the log can tell yours from theirs.
contentScript.listen("ownFriendAction", ({ otherId, action }) => noteOwnAction(otherId, action))

SETTINGS.load(() => {
	connect()

	SETTINGS.onChange(() => {
		if (enabled()) {
			connect()
		} else {
			disconnect()
		}
	})
})
