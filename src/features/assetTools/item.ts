import type { AssetId, BundleId } from "@/api/ids"
/** The catalog item the tools act on. Only an asset has an asset type. */
export type ToolItem = { kind: "Asset"; id: AssetId; assetTypeId: number } | { kind: "Bundle"; id: BundleId }
