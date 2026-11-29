import { defineFeature } from "@/core/features/define"

// Page world only: both patch Roblox's own robux badge.

export const cacheRobuxAmountFeature = defineFeature({
	id: "cacheRobuxAmount",
	settings: "general.cacheRobuxAmount",
	pages: "www",
	page: { name: "cacheRobuxAmount", eager: true },
})

export const higherRobuxPrecisionFeature = defineFeature({
	id: "higherRobuxPrecision",
	settings: "general.higherRobuxPrecision",
	pages: "www",
	page: { name: "higherRobuxPrecision", eager: true },
})
