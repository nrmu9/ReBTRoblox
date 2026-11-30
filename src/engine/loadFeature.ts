import { insertCSS } from "@/runtime/page"

const loaders = {
	previewer: () => import("@/engine/Preview"),
	explorer: () => import("@/engine/Explorer"),
	sourceViewer: () => import("@/engine/sourceViewer"),
	parser: () => import("@/engine/Parser"),
}

type FeatureName = keyof typeof loaders

export type Feature<K extends FeatureName> = Awaited<ReturnType<(typeof loaders)[K]>>

const styles: Record<string, string[]> = {
	sourceViewer: ["css/sourceviewer.css"],
}

const pending: Record<string, Promise<unknown>> = {}

export const loadOptionalFeature = <K extends FeatureName>(name: K): Promise<Feature<K>> => {
	const loader = loaders[name]

	if (!loader) {
		return Promise.reject(new Error(`Unknown optional feature "${name}"`))
	}

	if (!pending[name]) {
		if (styles[name]) {
			insertCSS(...styles[name])
		}

		// A chunk that failed to load, say mid update, gets another go next time.
		const loading = loader()
		pending[name] = loading
		loading.catch(() => {
			if (pending[name] === loading) {
				delete pending[name]
			}
		})
	}

	return pending[name] as Promise<Feature<K>>
}
