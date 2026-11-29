import type { Feature } from "@/core/features/define"

/**
 * The page world installs eager hooks at document_start, before the content script and so before
 * any feature is known; until a build step derives that list, this says where the two disagree.
 */
export const eagerHookProblems = (
	features: readonly Feature[],
	eagerHooks: readonly (readonly string[])[],
): string[] => {
	const problems: string[] = []

	for (const feature of features) {
		if (!feature.page?.eager) {
			continue
		}

		const listed = eagerHooks.find(([name]) => name === feature.page?.name)

		if (!listed) {
			problems.push(`${feature.id}: page hook ${feature.page.name} is missing from EAGER_HOOKS`)
		} else if (listed.slice(1).join() !== feature.settings.join()) {
			problems.push(
				`${feature.id}: EAGER_HOOKS gates ${feature.page.name} on [${listed.slice(1).join(", ")}], not [${feature.settings.join(", ")}]`,
			)
		}
	}

	return problems
}
