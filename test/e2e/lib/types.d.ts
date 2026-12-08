// Shapes the harness passes between its parts, for test/e2e/tsconfig.json.

import type { ChromeRun, FirefoxRun } from "../run"
import type { Context } from "./context"
import type { Match } from "./policy"

declare global {
	interface Window {
		/** Set by tests/features.js: the links its presses opened, as "<button> <path>". */
		__btrOpened?: string[]
	}
}

export type Mode = "replay" | "record" | "live"
export type BrowserName = "chrome" | "firefox"

/** Only Chrome's run reaches the background. Narrow on browserName before using inBackground. */
export type Run = ChromeRun | FirefoxRun

/** One entry of a file in tests/. */
export interface Test {
	name: string
	run(t: Context): Promise<void>
	/** Needs the add-on's storage as installed, so it runs before the others, alone. */
	freshStorage?: boolean
	/** In ms, in place of --timeout. */
	timeout?: number
}

export interface FakeRequest {
	method: string
	url: string
	/** Null where the browser hides it. */
	body: string | null
}

export interface FakeResponse {
	status?: number
	json?: unknown
	body?: string
	/** body is base64 rather than text. */
	base64?: boolean
	headers?: Record<string, string>
}

/** A fixed answer, or one made from the request. Null passes the request on. */
export type FakeAnswer = FakeResponse | ((request: FakeRequest) => FakeResponse | null)

export interface FakeCall {
	method: string
	url: string
	at: number
	from: "page" | "elsewhere"
}

export interface FakeRule {
	match: Match
	method?: string | undefined
	response: FakeAnswer
	calls: FakeCall[]
}

export interface SlowRule {
	match: Match
	method?: string | undefined
	ms: number
}

export type Header = [name: string, value: string]

/** An answer the harness gives in the network's place. */
export interface Reply {
	status: number
	headers: Header[]
	body: Buffer
}

/** What happens to one request: respond, block or send. */
export interface Decision {
	why: string
	respond?: Reply
	block?: "BlockedByClient" | "InternetDisconnected"
	send?: true
	/** In ms, set from the owner's slow rules. */
	delay?: number
}

/** What the network counts a request against: a test, or the orphan for those no test owns. */
export interface Tally {
	name: string | null
	fakes: FakeRule[]
	missing: Set<string>
	offsite: Set<string>
	writes: string[]
	served: number
	fuzzy: number
	trace?: string[] | null
	onProblem?(): void
}

/** A running test as the network sees it. */
export interface Owner extends Tally {
	name: string
	slows: SlowRule[]
}

/** A recorded response. Its body is stored apart, by hash. */
export interface RecordedEntry {
	/** Method, normalized address and a hash of the request body. */
	key: string
	/** Method and address without the query. */
	bare: string
	method: string
	url: string
	status: number
	headers: Header[]
	body: string | null
}

/** One test's file in .recordings. */
export interface RecordingFile {
	test: string
	recordedAt: string
	entries: RecordedEntry[]
}

/** The fields of src/platform/errorLog.ts's ErrorEntry the runner reads. */
export interface LogEntry {
	at: number
	where: string
	page?: string
	message: string
	count: number
}
