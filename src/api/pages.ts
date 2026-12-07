import type { Page } from "@/api/check"
import type { CallOptions } from "@/api/endpoint"
import { orNull } from "@/api/request"

export interface PagesOptions<T = unknown> extends CallOptions {
	/** Pages read at most; the list stops there. */
	maxPages?: number | undefined
	/** Told before each page is asked for, with how many came before it. */
	onPage?: ((pagesRead: number) => void) | undefined
	/** Given each page's items as it comes. */
	onItems?: ((items: readonly T[]) => void) | undefined
}

/** A paged endpoint from `api`, such as `api.badges.ofUser`. */
export type PagedCall<P, T> = (params: P, options?: CallOptions) => Promise<Page<T>>

/** Every page of a cursor list, following its cursor; null if any page failed, which would read as items removed. */
export const pages = async <P extends { cursor?: string | undefined }, T>(
	call: PagedCall<P, T>,
	params: Omit<P, "cursor">,
	{ maxPages = Infinity, onPage, onItems, ...options }: PagesOptions<T> = {},
): Promise<T[] | null> => {
	const all: T[] = []
	const seen = new Set<string>()
	let cursor = ""

	for (let read = 0; read < maxPages; read++) {
		onPage?.(read)
		// The first page goes without a cursor, as Roblox's own lists ask for it.
		const page = await orNull(call({ ...params, ...(cursor ? { cursor } : {}) } as P, options))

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
	}

	return all
}
