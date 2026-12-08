/** The catalog item the tools act on. Only an asset has an asset type. */
export type ToolItem = { kind: "Asset"; id: number; assetTypeId: number } | { kind: "Bundle"; id: number }
