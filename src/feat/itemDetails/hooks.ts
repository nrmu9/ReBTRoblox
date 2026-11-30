import { defineFeature } from "@/core/features/define"

/** Adds the .btr-buttons slot to React's item header, which the previewer and buttons fill. */
export const itemDetailsHooksFeature = defineFeature({
	id: "itemDetailsHooks",
	pages: "itemdetails",
	page: { name: "itemdetails", eager: true },
})
