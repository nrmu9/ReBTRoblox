// Any script on the page can send page events, so their arguments arrive unknown. See src/platform/pageInput.ts.

import type {
	ActivityEvent,
	ActivityUsage,
	ClearProgress,
	exportPage,
	FoundName,
	EventNames,
	getRecentEvents,
	importPage,
	SampleColumns,
} from "@/features/activity/store"
import type { Observation, PlayedTogether, PresenceSegment } from "@/features/activity/presence"
import type { PageSettings } from "@/platform/settings/types"
import type { ForceResult, ForceTarget } from "@/features/activity/data"
import type { CheckTimes } from "@/features/activity/schedule"
import type { KeptUpdate } from "@/features/activity/diff"
import type { KeptProfile } from "@/features/activity/state"
import type { Meta, Worn } from "@/features/avatar/adjustAccessories"
import type { ErrorReport } from "@/platform/errorLog"
import type { RateOption } from "@/features/robux/robuxToCash"
import type { PageHookName } from "@/runtime/define"
import type { GroupTotal, SpendRecord, Total } from "@/features/spending/data"
import type { SpendingSummary } from "@/features/spending/scan"
import type { RecentGame } from "@/features/home/continueOrder"
import type { InjectedFunctions } from "@/pageWorld/functions"
import type { GroupId, UserId } from "@/api/ids"
import type { ScanStatus, ServerFilter } from "@/features/servers/filterRules"

type Nothing = void

/** Tells friend actions taken on this browser apart from ones taken elsewhere. */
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

export interface FriendshipNotification {
	Type: string
	EventArgs: { UserId1: number; UserId2: number }
}

export interface ServerJoinInfo {
	jobId: string | null
	placeId: number | null
	dataCenterId: number | null
	placeVersion: number | null
	/** When Roblox gave the server out, in epoch ms. */
	startedAt: number | null
	rccVersion: string | null
	/** Empty for the normal release channel. */
	channel: string | null
	privateServerOwnerId: number | null
}

export type ServerAddress =
	/** `location` is null when the address is in none of the background's tables. */
	| { success: true; address: string; location: ServerLocation | null; info?: ServerJoinInfo }
	| { success: false; status: number | null; message?: string | null }

export type JoinLookup =
	| { kind: "private"; placeId: number; accessCode: string | null; linkCode: string | null }
	| { kind: "follow"; userId: UserId }
	| { kind: "game"; placeId: number }

export interface BlogPost {
	url: string
	date: string
	title: string
	desc: string
}

/** Per menu item, what it copies or opens. False hides it. */
export interface ContextMenuItems {
	types: string[]
	items: Record<string, unknown>
}

export interface BackgroundMessages {
	requestPermissions: { data: Nothing; answer: boolean }

	getSharedData: { data: Nothing; answer: import("@/platform/sharedData").SharedValues }
	setSetting: { data: { path: string; value: unknown; default: boolean }; answer: Nothing }

	/** Answers the cached posts first if there are any, then the fresh ones. */
	requestBlogFeed: { data: Nothing; answer: BlogPost[] }
	setCustomContextMenuItems: { data: ContextMenuItems | null; answer: Nothing }
	getServerAddress: { data: { placeId: number; jobId: string }; answer: ServerAddress }
	getJoinInfo: { data: JoinLookup; answer: ServerAddress }
	/** Holds a slot in this user's server while Instant Join launches the client. */
	instantJoinReserve: { data: UserId; answer: Nothing }
	/** The game this tab was redirected from to Roblox's error page, if any. */
	privateGameRedirect: { data: Nothing; answer: number | null }

	/** Firefox only. true once held, then false when released. false at once if busy and ifAvailable. */
	tabLock: { data: { name: string; ifAvailable: boolean }; answer: boolean }
	tabUnlock: { data: { name: string }; answer: Nothing }

	errorLog: { data: ErrorReport; answer: Nothing }
	errorLogClear: { data: Nothing; answer: Nothing }

	friendshipLive: { data: FriendshipNotification[]; answer: Nothing }
	ownFriendAction: { data: { otherId: UserId; action: FriendAction }; answer: Nothing }
	/** Takes the waiting unfriend alerts for this account so only one tab shows them. */
	unfriendAlertsTake: {
		data: UserId
		answer: import("@/features/activity/unfriendAlert").UnfriendAlert[]
	}

	recordPresences: { data: Observation[]; answer: Nothing }
	getPresenceHistory: { data: number; answer: PresenceSegment[] }
	getPlayedTogether: { data: number; answer: PlayedTogether }
	/** Last seen online times by user id, for those ever seen. */
	getLastOnline: { data: number[]; answer: Record<number, number> }

	/** These answer null when the database fails. */
	activityUsage: { data: Nothing; answer: ActivityUsage | null }
	/** Answers as it goes, with `done` at the end. */
	activityClear: { data: number | null; answer: ClearProgress | null }
	activityEvents: {
		data: { userId: number; kinds?: readonly ActivityEvent["kind"][] | undefined; since?: number }
		answer: ActivityEvent[] | null
	}
	activitySamples: { data: { userId: number; since?: number }; answer: SampleColumns | null }
	activityRecent: {
		data: { before?: number | undefined; beforeId?: number | undefined; limit?: number }
		answer: Awaited<ReturnType<typeof getRecentEvents>> | null
	}
	activityKnownNames: { data: UserId[]; answer: FoundName[] | null }
	activityFillNames: { data: EventNames[]; answer: Nothing | null }
	activityExportPage: {
		data: { store: "presence" | "events"; after: number; limit: number }
		answer: Awaited<ReturnType<typeof exportPage>> | null
	}
	activityImportPage: {
		data: { importId: string; store: "presence" | "events"; records: unknown[] }
		answer: Awaited<ReturnType<typeof importPage>> | null
	}
	activityRefresh: { data: UserId; answer: Nothing }
	activityForceCheck: { data: ForceTarget; answer: ForceResult }
	activityChecks: { data: UserId; answer: CheckTimes }
	/** Saved only for the people the user chose to keep. */
	activityKeep: { data: KeptUpdate & { userId: UserId }; answer: Nothing }
	activityKept: { data: UserId; answer: KeptProfile | null }
	activityKeptCount: { data: Nothing; answer: number | null }
	activityKeptClear: { data: Nothing; answer: boolean | null }
	/** Every saved profile by user id, for a backup. */
	activityKeptExport: { data: Nothing; answer: Record<string, unknown> | null }
	/** How many were added or changed. */
	activityKeptImport: { data: Record<string, unknown>; answer: number | null }

	/** By signed-in user id. These answer null when the database fails. */
	spendingRefresh: { data: UserId; answer: Nothing | null }
	spendingSummary: { data: UserId; answer: SpendingSummary | null }
	spendingGroups: {
		data: { userId: UserId; from?: number | undefined; to?: number | undefined }
		answer: { total: Total; creators: GroupTotal[]; experiences: GroupTotal[] } | null
	}
	/** Newest first. creator looks like "User:1". */
	spendingPurchases: {
		data: {
			userId: UserId
			creator?: string | undefined
			universeId?: number | undefined
			from?: number | undefined
			to?: number | undefined
		}
		answer: SpendRecord[] | null
	}
	spendingInsights: {
		/** Without wait, the balance and Roblox's totals may be the last ones read. */
		data: {
			userId: UserId
			range: import("@/features/spending/history").InsightsRange
			wait?: boolean
		}
		answer: import("@/features/spending/insightsSource").InsightsAnswer | null
	}
	spendingGame: {
		data: { userId: UserId; universeId: number }
		answer:
			| (Total & {
					last: number | null
					top: import("@/features/spending/data").ItemTotal[]
					complete: boolean
			  })
			| null
	}
	earningsRefresh: { data: UserId; answer: Nothing | null }
	earningsSummary: { data: UserId; answer: import("@/features/spending/earnings").EarningsSummary | null }
	earningsGroups: {
		data: { userId: UserId; from?: number | undefined; to?: number | undefined }
		answer: import("@/features/spending/earnings").EarningsGroups | null
	}
	/** Newest first. key is the entry's key in that list. */
	earningsRecords: {
		data: {
			userId: UserId
			list: import("@/features/spending/earnData").RevenueList
			key: string
			from?: number | undefined
			to?: number | undefined
		}
		answer: SpendRecord[] | null
	}
	/** refresh reads the newest sales again if they weren't read in the last few minutes. */
	earningsPending: {
		data: { userId: UserId; refresh: boolean }
		answer: import("@/features/spending/earnings").PendingAnswer | null
	}
	/** By community id. Null when its sales can't be read. */
	groupPending: { data: GroupId; answer: import("@/features/spending/earnData").PendingSoon | null }

	/** The banned profile or hidden item this tab was redirected away from, if any. */
	hiddenPageRedirect: { data: Nothing; answer: import("@/features/hiddenPages/paths").HiddenTarget | null }

	/** Endpoint calls only the background can make. */
	apiInBackground: {
		data: { name: import("@/api/background").BackgroundEndpoint; params: unknown }
		answer: import("@/api/background").BackgroundAnswer
	}
}

export type BackgroundMessage = keyof BackgroundMessages
export type MessageData<K extends BackgroundMessage> = BackgroundMessages[K]["data"]
export type MessageAnswer<K extends BackgroundMessage> = BackgroundMessages[K]["answer"]

/** Answers can come in parts, each but the last with `hasMore`. cancel ends with no answer. */
export interface Responder<T> {
	(answer: T, hasMore?: boolean): void
	cancel(): void
}

export type MessageHandler<K extends BackgroundMessage> = (
	data: MessageData<K>,
	respond: Responder<MessageAnswer<K>>,
	port: chrome.runtime.Port,
) => unknown

export type { PageSettings }

export type CashOption = RateOption

export interface ServerLocation {
	city: string
	/** Missing for a few places outside the US. */
	region?: { name: string; code: string }
	country: { name: string; code: string }
}

export type ServerDetails =
	| { kind: "located"; address: string; location: ServerLocation; info?: ServerJoinInfo }
	/** Roblox gave an address that none of the background's tables place. */
	| { kind: "unplaced"; address: string; info?: ServerJoinInfo }
	/** `message` is Roblox's refusal reason, which tells paid access from a private server. */
	| { kind: "refused"; status: number | null; message: string | null }

export type InjectedName = keyof InjectedFunctions

export interface InjectEvents {
	/** injectScript.call checks the arguments against the function. */
	call: [name: InjectedName, args: readonly unknown[]]
	/** A feature's page hook. Called each time the feature starts but installed only the first time. */
	hook: [name: PageHookName]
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
	setServerFilter: [filter: ServerFilter]
	setServerScan: [action: "stop" | "continue"]
	requestProfileData: [userId: string]
	replayContinueOrder: []
	/** The answer to localGet, sent during its dispatch. */
	localValue: [key: string, value: unknown]
}

/** Sent once, as btroblox/init. */
export type InitArgs = [settings: PageSettings, isDevMode: boolean, cashOption: CashOption]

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
	/** Null when no filter is on. */
	serverScan: [status: ScanStatus | null]
	injectError: [name: string, stack: string]
	/** A page world feature found Roblox's data in a shape it doesn't know, and left it alone. */
	shapeChanged: [feature: string, what: string]
	devWhatsNew: [since: string | null]
	devRateLimit: [seconds: number]
	/** Newest visit first. */
	continueOrder: [games: RecentGame[]]
	robuxPostAnswer: [requestId: string, status: number, json: string]
	purchaseClosed: [token: number, kind: string, id: string, price: number]
	privateServerCreated: [vipServerId: number]
	avatarSearchWorn: [assetIds: number[]]
	avatarSearchClickFailed: [itemId: number]
	/** An inventory or favorites list's first page once answered. whole is true when it holds every item. */
	inventoryList: [url: string, whole: boolean]
	inventoryBadgeDates: [userId: number, badgeIds: number[]]
	/** btrLocalStorage, for the keys src/platform/localValues.ts opens to the page world. */
	localGet: [key: string]
	/** Null removes it. */
	localSet: [key: string, value: unknown]
}
