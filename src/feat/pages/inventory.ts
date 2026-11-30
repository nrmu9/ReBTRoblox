import type { Feature } from "@/core/features/define"
import { inventoryHoverPreviewFeature } from "@/feat/assetTools/hoverPreview"
import { inventoryEmbedFeature } from "@/feat/inventory/embed"
import { inventoryToolsFeature } from "@/feat/inventory/tools"

// Inventory pages, also inside the profile's frame, run from js/pages/inventory.js; each list starts in order.

export const inventory = [
	inventoryEmbedFeature,
	inventoryHoverPreviewFeature,
	inventoryToolsFeature,
] as const satisfies readonly Feature<string, "inventory">[]
