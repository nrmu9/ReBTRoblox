import { defineFeature } from "@/runtime/define"

/** Passkeys from a password manager in the Creator Hub's 2-step frame, in Firefox: see ./protocol.ts. */
export const creatorHubPasskeysFeature = defineFeature({
	id: "creatorHubPasskeys",
	pages: "create",
	settings: ["create.enabled", "create.fixPasskeys"],
	page: { name: "creatorHubPasskeys" },
})
