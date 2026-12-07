import { loadCSS } from "@/runtime/page"

const loaders = {
	previewer: () => import("@/engine/Preview"),
	explorer: () => import("@/engine/Explorer"),
	sourceViewer: () => import("@/engine/sourceViewer"),
	parser: () => import("@/engine/Parser"),
}

type FeatureName = keyof typeof loaders

export type Feature<K extends FeatureName> = Awaited<ReturnType<(typeof loaders)[K]>>

// The source viewer takes its colours from the Explorer's sheet.
const styles: Partial<Record<FeatureName, string[]>> = {
	explorer: ["css/explorer.css"],
	sourceViewer: ["css/explorer.css", "css/sourceviewer.css"],
}

const STYLES_TIMEOUT = 1000

const pending: Record<string, Promise<unknown>> = {}

export const loadOptionalFeature = <K extends FeatureName>(name: K): Promise<Feature<K>> => {
	const loader = loaders[name]

	if (!loader) {
		return Promise.reject(new Error(`Unknown optional feature "${name}"`))
	}

	if (!pending[name]) {
		const styled = Promise.all((styles[name] ?? []).map((path) => loadCSS(path, STYLES_TIMEOUT)))

		// A chunk that failed to load, say mid update, gets another go next time.
		const loading = Promise.all([loader(), styled]).then(([module]) => module)
		pending[name] = loading
		loading.catch(() => {
			if (pending[name] === loading) {
				delete pending[name]
			}
		})
	}

	return pending[name] as Promise<Feature<K>>
}
