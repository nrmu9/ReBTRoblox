import type { Page } from "@/api/check"
import type { CallOptions } from "@/api/endpoint"
import { orNull } from "@/api/request"

export interface PagesOptions<T = unknown> extends CallOptions {
	maxPages?: number | undefined
	/** Called before each page with the number of pages read so far. */
	onPage?: ((pagesRead: number) => void) | undefined
	onItems?: ((items: readonly T[]) => void) | undefined
	/** Called when `maxPages` stopped it with more left. Pages often hold fewer than asked for, so a count can't tell. */
	onCut?: (() => void) | undefined
}

export type PagedCall<P, T> = (params: P, options?: CallOptions) => Promise<Page<T>>

/** Null if any page failed, since a partial list would read as items removed. */
export const pages = async <const Q extends object, T>(
	call: PagedCall<Q & { cursor?: string }, T>,
	params: Q,
	{ maxPages = Infinity, onPage, onItems, onCut, ...options }: PagesOptions<T> = {},
): Promise<T[] | null> => {
	const all: T[] = []
	const seen = new Set<string>()
	let cursor = ""

	for (let read = 0; read < maxPages; read++) {
		onPage?.(read)
		// The first page goes without a cursor, as Roblox's own lists ask for it.
		const page = await orNull(call({ ...params, ...(cursor ? { cursor } : {}) }, options))

		if (!page) {
			return null
		}

		all.push(...page.items)
		onItems?.(page.items)

		if (!page.next || seen.has(page.next)) {
			break
		}

		seen.add(page.next)
		cursor = page.next

		if (read === maxPages - 1) {
			onCut?.()
		}
	}

	return all
}
