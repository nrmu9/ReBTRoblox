// What each message between the extension's worlds carries, in one place, so
// both ends of every message agree on it. Types, and the few lists both ends
// check against: the three worlds share no code, and each takes what it needs.
//
//   content script -> background   BackgroundMessages (a port, src/core/messaging.ts)
//   content script -> page world   InjectEvents and InitArgs (CustomEvents)
//   page world -> content script   PageEvents (CustomEvents)
//
// The page world shares the page with Roblox's scripts and anything else on
// it, and any of them can send the same events, so the content script gets
// every argument of a page event as unknown and checks it (src/core/pageInput.ts).

import type {
	ActivityEvent,
	ActivityUsage,
	exportPage,
	getRecentEvents,
	importPage,
} from "@/feat/activity/store"
import type { Observation, PlayedTogether, PresenceSegment } from "@/feat/activity/presence"
import type { ForceResult, ForceTarget } from "@/feat/activity/data"
import type { CheckTimes } from "@/feat/activity/schedule"
import type { Meta, Worn } from "@/feat/adjustAccessories"
import type { ErrorReport } from "@/feat/errorLog"
import type { RateOption } from "@/feat/robuxToCash"
import type { GroupTotal, SpendRecord, Total } from "@/feat/spending/data"
import type { SpendingSummary } from "@/feat/spending/scan"
import type { RecentGame } from "@/feat/home/continueOrder"
import type { InjectedFunctions } from "@/entries/inject/functions"

/** Nothing: a message with no data, or no answer. */
type Nothing = void

// Content script to background.

/** Friend actions taken on this browser, to tell apart from ones taken elsewhere. */
export const FRIEND_ACTIONS = [
	"unfriend",
	"request",
	"accept",
	"decline",
	"declineAll",
	"block",
	"unblock",
] as const
export type FriendAction = (typeof FRIEND_ACTIONS)[number]

/** A friendship change Roblox's live connection pushed to a tab. */
export interface FriendshipNotification {
	Type: string
	EventArgs: { UserId1: number; UserId2: number }
}

/** What a join answer from Roblox tells about a server besides its address. */
export interface ServerJoinInfo {
	jobId: string | null
	placeId: number | null
	dataCenterId: number | null
	placeVersion: number | null
	/** When Roblox gave the server out, in ms since 1970: how long it has been up. */
	startedAt: number | null
	rccVersion: string | null
	/** Roblox's release channel for the server, empty for the normal one. */
	channel: string | null
	privateServerOwnerId: number | null
}

/** What the background found for a server: its address, or Roblox's status and message for why not. */
export type ServerAddress =
	| { success: true; address: string; info?: ServerJoinInfo }
	| { success: false; status: number | null; message?: string | null }

/** A join What Am I Joining asks about, as Roblox's client would ask to join it. */
export type JoinLookup =
	| { kind: "private"; placeId: number; accessCode: string | null; linkCode: string | null }
	| { kind: "follow"; userId: number }
	| { kind: "game"; placeId: number }

/** A newsroom post, for the blog feed in the sidebar. */
export interface BlogPost {
	url: string
	date: string
	title: string
	desc: string
}

/**
 * What the right click menu offers for what is under the pointer: the kinds of
 * target, and for each menu item what it copies or opens, false to hide it.
 */
export interface ContextMenuItems {
	types: string[]
	items: Record<string, unknown>
}

/** What a call the background makes for a page answers: its result, or the error's message. */
export type BackgroundCallResult = { success: true; result: unknown } | { success: false; result: string }

export interface BackgroundMessages {
	checkPermissions: { data: Nothing; answer: boolean }
	requestPermissions: { data: Nothing; answer: boolean }

	getSharedData: { data: Nothing; answer: Record<string, unknown> }
	setSetting: { data: { path: string; value: unknown; default: boolean }; answer: Nothing }

	/** Answers the cached posts first if there are any, then the fresh ones. */
	requestBlogFeed: { data: Nothing; answer: BlogPost[] }
	setCustomContextMenuItems: { data: ContextMenuItems | null; answer: Nothing }
	getServerAddress: { data: { placeId: number; jobId: string }; answer: ServerAddress }
	/** Asks Roblox's join service about a private server, a followed user's server or a new match. */
	getJoinInfo: { data: JoinLookup; answer: ServerAddress }
	/** Keeps a place for you in this user's server, as Instant Join launches the client. */
	instantJoinReserve: { data: number; answer: Nothing }
	/** The game this tab was sent away from to Roblox's error page, if any. */
	privateGameRedirect: { data: Nothing; answer: number | null }

	errorLog: { data: ErrorReport; answer: Nothing }
	errorLogClear: { data: Nothing; answer: Nothing }

	friendshipLive: { data: FriendshipNotification[]; answer: Nothing }
	ownFriendAction: { data: { otherId: number; action: FriendAction }; answer: Nothing }

	recordPresences: { data: Observation[]; answer: Nothing }
	getPresenceHistory: { data: number; answer: PresenceSegment[] }
	getPlayedTogether: { data: number; answer: PlayedTogether }

	/** These answer null when the database fails. */
	activityUsage: { data: Nothing; answer: ActivityUsage | null }
	activityClear: { data: number | null; answer: Nothing | null }
	activityClearUser: { data: number; answer: Nothing | null }
	activityEvents: {
		data: { userId: number; kinds?: ActivityEvent["kind"][] | undefined; since?: number }
		answer: ActivityEvent[] | null
	}
	activityRecent: {
		data: { before?: number | undefined; beforeId?: number | undefined; limit?: number }
		answer: Awaited<ReturnType<typeof getRecentEvents>> | null
	}
	activityExportPage: {
		data: { store: "presence" | "events"; after: number; limit: number }
		answer: Awaited<ReturnType<typeof exportPage>> | null
	}
	activityImportPage: {
		data: { importId: string; store: "presence" | "events"; records: unknown[] }
		answer: Awaited<ReturnType<typeof importPage>> | null
	}
	activityRefresh: { data: number; answer: Nothing }
	activityForceCheck: { data: ForceTarget; answer: ForceResult }
	activityChecks: { data: number; answer: CheckTimes }

	/** The spending scan, by the signed in user's id. These answer null when the database fails. */
	spendingRefresh: { data: number; answer: Nothing | null }
	spendingSummary: { data: number; answer: SpendingSummary | null }
	spendingGroups: {
		data: { userId: number; from?: number | undefined; to?: number | undefined }
		answer: { total: Total; creators: GroupTotal[]; experiences: GroupTotal[] } | null
	}
	/** Purchases, newest first, from one creator ("User:1") or experience if given. */
	spendingPurchases: {
		data: {
			userId: number
			creator?: string | undefined
			universeId?: number | undefined
			from?: number | undefined
			to?: number | undefined
		}
		answer: SpendRecord[] | null
	}
	spendingGame: {
		data: { userId: number; universeId: number }
		answer: (Total & { last: number | null; complete: boolean }) | null
	}

	/** RobloxApi calls only the background can make, each by its name there. */
	[call: `RobloxApi.${string}`]: {
		data: { args: unknown; xsrf: string | null }
		answer: BackgroundCallResult
	}
}

export type BackgroundMessage = keyof BackgroundMessages
export type MessageData<K extends BackgroundMessage> = BackgroundMessages[K]["data"]
export type MessageAnswer<K extends BackgroundMessage> = BackgroundMessages[K]["answer"]

/**
 * How a background handler answers. An answer can come in parts, each but the
 * last with `hasMore`; cancel ends it with no answer.
 */
export interface Responder<T> {
	(answer: T, hasMore?: boolean): void
	cancel(): void
}

export type MessageHandler<K extends BackgroundMessage> = (
	data: MessageData<K>,
	respond: Responder<MessageAnswer<K>>,
	port: chrome.runtime.Port,
) => unknown

// Content script to page world.

/** The settings the page world gets: every group's, but the private ones. */
export type PageSettings = Record<string, Record<string, unknown>>

/** The robux conversion the page world shows prices in. */
export type CashOption = RateOption

/** A server's location, as the server lists show it. */
export interface ServerLocation {
	city: string
	region: { name: string; code: string }
	country: { name: string; code: string }
}

/** A server looked up: where it is, or why that isn't known. */
export interface ServerDetails {
	success: boolean
	status?: number | null
	address?: string
	location?: ServerLocation
	statusText?: string
	statusTextLong?: string
	info?: ServerJoinInfo
	/** Roblox's reason when it won't let you in, which tells paid access from a private server. */
	message?: string | null
}

export type InjectedName = keyof InjectedFunctions

export interface InjectEvents {
	/** Runs the page world function of this name: see src/entries/inject/functions.ts. */
	call: { [K in InjectedName]: [name: K, args: Parameters<InjectedFunctions[K]>] }[InjectedName]
	updateSettings: [settings: PageSettings, cashOption: CashOption]
	adjustAsset: [assetId: number, meta: Meta | null]
	replayRobloxResponses: []
	updateExperiment: [experiment: string, key: string, value: unknown]
	forceRefreshThumbnail: []
	skinColorError: []
	updateOwnedAssets: [changes: Record<number, boolean>]
	updateTemplate: [key: string, html: string]
	listenForTemplate: [key: string]
	setServerRegion: [jobId: string, details: ServerDetails]
	requestProfileData: [userId: string]
	/** Accurate Continue: asks the page world for the Recently Visited list again. */
	replayContinueOrder: []
}

/** What btroblox/init hands the page world, once. */
export type InitArgs = [settings: PageSettings, isDevMode: boolean, cashOption: CashOption]

// Page world to content script.

/** A row of the home page, as the page world reads it from Roblox's answer. */
export interface HomeRow {
	id: string
	title?: string
	subtitle?: string
}

export interface PageEvents {
	initTemplate: [key: string, html: string]
	updateBodyColors: []
	adjustOpen: [list: Worn[]]
	adjustWorn: [list: Worn[]]
	adjustResult: [assetId: number, ok: boolean]
	checkOwnedAsset: [assetId: number]
	inventoryUpdateEnd: []
	ownFriendAction: [otherId: number, action: FriendAction]
	robloxResponse: [url: string, json: unknown]
	robloxPresenceLive: [presences: unknown[], starts: Record<number, number>]
	robloxFriendshipLive: [notifications: unknown[]]
	populateExperiment: [experiment: string, key: string, value: unknown]
	onFirstAuth: [json: unknown]
	stateChange: []
	homeRows: [rows: HomeRow[]]
	chatJumpDone: [conversation: string, message: string, ok: boolean]
	profileData: [json: unknown]
	getServerRegion: [placeId: number, jobId: string]
	injectError: [name: string, stack: string]
	devWhatsNew: [since: string | null]
	devRateLimit: [seconds: number]
	/** Accurate Continue: your recently visited games, newest visit first. */
	continueOrder: [games: RecentGame[]]
	/** What Roblox answered a transfer request, its data as JSON. */
	robuxPostAnswer: [requestId: string, status: number, json: string]
}

/** A page event's arguments as the content script gets them: anything, to be checked. */
export type FromPage<T extends unknown[]> = { [I in keyof T]: unknown }
