import { defineFeature } from "@/core/features/define"

// Page world only: both patch Roblox's own robux badge.

export const cacheRobuxAmountFeature = defineFeature({
	id: "cacheRobuxAmount",
	pages: "www",
	page: { name: "cacheRobuxAmount", eager: true },
})

export const higherRobuxPrecisionFeature = defineFeature({
	id: "higherRobuxPrecision",
	pages: "www",
	page: { name: "higherRobuxPrecision", eager: true },
})
