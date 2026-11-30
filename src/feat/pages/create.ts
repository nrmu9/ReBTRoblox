import type { Feature } from "@/core/features/define"
import { createAssetOptionsFeature, createDownloadVersionFeature } from "@/feat/create/dashboard"
import { createStoreFeature } from "@/feat/create/store"

// Creator Dashboard and Store pages, run from js/pages/create.js; each list starts in order.

export const create_dashboard = [
	createAssetOptionsFeature,
	createDownloadVersionFeature,
] as const satisfies readonly Feature<string, "create_dashboard">[]

export const create_store = [createStoreFeature] as const satisfies readonly Feature<string, "create_store">[]
