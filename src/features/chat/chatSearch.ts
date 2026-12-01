import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { req, find } from "@/dom/query"

export const startChatSearch = (): void => {
	watch<HTMLElement>(".react-chat-dialog-header-actions", (actions) => {
		const shell = actions.closest<HTMLElement>(".react-chat-dialog-shell")
		const template = find<HTMLButtonElement>(actions, "button")

		if (!shell || !template || find(actions, ".btr-chat-search-button")) {
			return
		}

		const button = html<HTMLButtonElement>`<button
			type="button"
			aria-label="Search messages"
			aria-pressed="false"
		>
			<div aria-hidden="true" data-testid="foundation-web-state-layer"></div>
			<span class="icon icon-regular-magnifying-glass size-500 content-emphasis"></span>
		</button>`

		button.className = `${template.className} btr-chat-search-button`
		button.title = "Search messages"
		req(button, "div").className = find(template, "div")?.className ?? ""

		actions.prepend(button)
		// The search itself loads with the first chat, not with every page.
		void import("@/features/chat/chatSearchPanel").then(({ attachSearch }) => attachSearch(shell, button))
	})
}

export const chatSearchFeature = defineFeature({
	id: "chatSearch",
	settings: "general.chatSearch",
	pages: "www",
	live: false,
	run({ settings }) {
		if (!settings.get("general.hideChat")) {
			injectScript.call("chatConversationIds")
			startChatSearch()
		}
	},
})
