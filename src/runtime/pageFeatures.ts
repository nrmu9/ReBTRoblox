import type { Feature, PageName } from "@/runtime/define"
import { eagerHookProblems } from "@/runtime/eager"
import type { FeatureRuntime } from "@/runtime/featureRuntime"
import { EAGER_HOOKS } from "@/pageWorld/eagerHooks"
import { mark } from "@/dev/perf"

/** One feature list per page, named after the page. */
export type GroupExports = Readonly<Record<string, readonly Feature[] | undefined>>

export interface PageFeatures {
	/** Starts loading a page's code early, such as while settings are still loading. */
	preload(page: PageName): void
	/** Adds the page's features to the runtime the first time. Resolves once they have started. */
	open(page: PageName, runtime: FeatureRuntime): Promise<void>
}

/** Each group's code loads once, the first time one of its pages opens. */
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

			// A script that failed, for example mid update, gets another try on the next visit.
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
