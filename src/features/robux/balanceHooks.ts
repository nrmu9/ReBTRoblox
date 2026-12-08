import { defineFeature } from "@/runtime/define"

// Page world only. Both patch Roblox's own robux badge.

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
