import type { Feature, PageName } from "@/core/features/define"
import { eagerHookProblems } from "@/core/features/eager"
import type { FeatureRuntime } from "@/core/features/runtime"
import { EAGER_HOOKS } from "@/entries/inject/eagerHooks"
import { mark } from "@/core/perf"

/** A group's exports: one feature list per page, named after it. */
export type GroupExports = Readonly<Record<string, readonly Feature[] | undefined>>

export interface PageFeatures {
	/** Starts loading a page's code early, such as while settings are still loading. */
	preload(page: PageName): void
	/** Adds the page's features to the runtime the first time; resolves once they have started. */
	open(page: PageName, runtime: FeatureRuntime): Promise<void>
}

/** Page features come in groups of pages, each group's code loaded once, the first time one of its pages opens. */
export const createPageFeatures = <Group extends string>(
	groups: Partial<Record<PageName, Group>>,
	loadGroup: (group: Group) => Promise<GroupExports>,
): PageFeatures => {
	const loading = new Map<Group, Promise<GroupExports>>()
	const added = new Set<PageName>()

	const load = (page: PageName): Promise<readonly Feature[]> => {
		const group = groups[page]

		if (!group) {
			return Promise.resolve([])
		}

		let promise = loading.get(group)

		if (!promise) {
			promise = loadGroup(group)
			loading.set(group, promise)

			// A script that failed, say mid update, gets another go on the next visit.
			promise.catch(() => loading.delete(group))
		}

		return promise.then((exports) => exports[page] ?? [])
	}

	return {
		preload(page) {
			load(page).catch(() => {})
		},

		async open(page, runtime) {
			const list = await load(page)

			if (added.has(page)) {
				return
			}
			added.add(page)
			mark("page-code")

			if (__DEV__) {
				for (const problem of eagerHookProblems(list, EAGER_HOOKS)) {
					console.error(`[btr] ${problem}`)
				}
			}

			runtime.add(list)
		},
	}
}
