import { isApiError } from "@/api"
import { runPaced, sendWrite, type RunResult, type WriteAnswer } from "@/features/bulk/run"
import { delay } from "@/util"

/** More than this in one request errors. */
export const PER_READ_REQUEST = 20
const THREADS = 5
const PAGE_GAP = 500
const WRITE_GAP = 500
/** Tries per request for answers that might go through next time. */
const TRIES = 3
const RETRY_GAP = 2000

interface PageMessage {
	id: number
	isRead: boolean
}

export interface MarkAllDeps {
	unreadCount: () => Promise<number>
	page: (pageNumber: number) => Promise<{ totalPages: number; collection: readonly PageMessage[] }>
	markRead: (messageIds: number[]) => Promise<unknown>
	progress?: (text: string) => void
	wait?: (ms: number) => Promise<unknown>
}

const transient = (err: unknown): boolean =>
	isApiError(err) &&
	(err.kind === "network" || err.kind === "timeout" || (err.kind === "status" && err.status >= 500))

/** Tried again with a growing pause, but only while the failure looks passing. */
const withTries = async <T>(ask: () => Promise<T>, wait: (ms: number) => Promise<unknown>): Promise<T> => {
	for (let tries = 1; ; tries++) {
		try {
			return await ask()
		} catch (err) {
			if (tries >= TRIES || !transient(err)) {
				throw err
			}
			await wait(RETRY_GAP * 2 ** (tries - 1))
		}
	}
}

/** Reads every inbox page for unread ids, then marks them read in paced batches. */
export const markAllUnread = async ({
	unreadCount,
	page,
	markRead,
	progress,
	wait = delay,
}: MarkAllDeps): Promise<RunResult> => {
	const total = await withTries(unreadCount, wait)
	const ids: number[] = []
	let left = total
	let totalPages = 0
	let pagesRead = 0

	const read = async (pageNumber: number) => {
		const json = await withTries(() => page(pageNumber), wait)

		for (const msg of json.collection) {
			if (!msg.isRead) {
				ids.push(msg.id)
				left--
			}
		}

		pagesRead++
		progress?.(`${Math.min(pagesRead, totalPages)}/${totalPages} (${total - left}/${total})`)
		return json
	}

	if (total > 0) {
		totalPages = 1
		totalPages = (await read(0)).totalPages
		const pages: number[] = []

		// Pages count from 0; asking one past the end only gives an empty page.
		for (let i = 1; i <= totalPages; i++) {
			pages.push(i)
		}

		const thread = async () => {
			for (;;) {
				const next = pages.shift()

				if (next === undefined || left <= 0) {
					return
				}

				await read(next)
				await wait(PAGE_GAP)
			}
		}

		await Promise.all(Array.from({ length: Math.min(THREADS, pages.length) }, thread))
	}

	const batches: number[][] = []

	for (let i = 0; i < ids.length; i += PER_READ_REQUEST) {
		batches.push(ids.slice(i, i + PER_READ_REQUEST))
	}

	let blocked = false
	let marked = 0

	return runPaced(
		batches,
		(batch): Promise<WriteAnswer> =>
			sendWrite(() =>
				withTries(() => markRead(batch), wait).catch((err: unknown) => {
					blocked ||= isApiError(err) && err.kind === "blocked"
					throw err
				}),
			),
		{
			gap: WRITE_GAP,
			wait,
			// A blocked write would come back at once for every batch left.
			cancelled: () => blocked,
			onResult: (batch, _, ok) => {
				if (ok) {
					marked += batch.length
					progress?.(`${marked}/${ids.length}`)
				}
			},
		},
	)
}
