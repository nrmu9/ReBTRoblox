import type { Feature } from "@/core/features/define"
import { catalogHoverPreviewFeature } from "@/feat/assetTools/hoverPreview"
import { catalogOwnedAssetsFeature } from "@/feat/catalog/ownedAssets"

// Marketplace pages, run from js/pages/catalog.js; each list starts in order.

export const catalog = [
	catalogHoverPreviewFeature,
	catalogOwnedAssetsFeature,
] as const satisfies readonly Feature<string, "catalog">[]
