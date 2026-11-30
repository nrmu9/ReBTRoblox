import { defineFeature } from "@/core/features/define"

const BODY_CLASS = "btr-messages"

/** css/messages.css applies under this class. */
export const messagesLayoutFeature = defineFeature({
	id: "messagesLayout",
	settings: "messages.enabled",
	pages: "messages",
	async run(ctx) {
		const body = await ctx.waitFor("body")

		if (body) {
			body.classList.add(BODY_CLASS)
			ctx.signal.addEventListener("abort", () => body.classList.remove(BODY_CLASS), { once: true })
		}
	},
})
