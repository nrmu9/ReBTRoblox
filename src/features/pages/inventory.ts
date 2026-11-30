import type { Feature } from "@/runtime/define"
import { inventoryHoverPreviewFeature } from "@/features/assetTools/hoverPreview"
import { inventoryEmbedFeature } from "@/features/inventory/embed"
import { inventoryToolsFeature } from "@/features/inventory/tools"

// Inventory pages, also inside the profile's frame, run from js/pages/inventory.js; each list starts in order.

export const inventory = [
	inventoryEmbedFeature,
	inventoryHoverPreviewFeature,
	inventoryToolsFeature,
] as const satisfies readonly Feature<string, "inventory">[]
