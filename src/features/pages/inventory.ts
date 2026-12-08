import type { Feature } from "@/runtime/define"
import { inventoryHoverPreviewFeature } from "@/features/assetTools/hoverPreview"
import { inventoryEmbedFeature } from "@/features/inventory/embed"
import { favoritesSortFeature, inventorySortFeature } from "@/features/inventory/sort"
import { inventoryToolsFeature } from "@/features/inventory/tools"

// Inventory and favorites pages, run from js/pages/inventory.js. Each list starts in order.
// The inventory list also runs inside the profile's frame.

export const inventory = [
	inventoryEmbedFeature,
	inventoryHoverPreviewFeature,
	inventoryToolsFeature,
	inventorySortFeature,
] as const satisfies readonly Feature<string, "inventory">[]

export const favorites = [favoritesSortFeature] as const satisfies readonly Feature<string, "favorites">[]
