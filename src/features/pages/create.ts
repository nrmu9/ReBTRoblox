import type { Feature } from "@/runtime/define"
import { createAssetOptionsFeature, createDownloadVersionFeature } from "@/features/create/dashboard"
import { createStoreFeature } from "@/features/create/store"

// Creator Dashboard and Store pages, run from js/pages/create.js; each list starts in order.

export const create_dashboard = [
	createAssetOptionsFeature,
	createDownloadVersionFeature,
] as const satisfies readonly Feature<string, "create_dashboard">[]

export const create_store = [createStoreFeature] as const satisfies readonly Feature<string, "create_store">[]
