import type { Feature } from "@/runtime/define"
import { catalogHoverPreviewFeature } from "@/features/assetTools/hoverPreview"
import { catalogOwnedAssetsFeature } from "@/features/catalog/ownedAssets"

// Marketplace pages, run from js/pages/catalog.js. Each list starts in order.

export const catalog = [
	catalogHoverPreviewFeature,
	catalogOwnedAssetsFeature,
] as const satisfies readonly Feature<string, "catalog">[]
