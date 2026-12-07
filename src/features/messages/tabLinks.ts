import { defineFeature } from "@/runtime/define"

// The sidebar and top bar always name the inbox, which would win over the chosen default tab.
const NAV = "#navigation-container, #header, .left-nav, nav"
const INBOX = /\/my\/messages\/?#!\/inbox$/i

/** Points the navigation's Messages links at the default tab. */
export const messagesTabLinksFeature = defineFeature({
	id: "messagesTabLinks",
	settings: ["messages.enabled", "messages.defaultTab"],
	pages: "www",
	run({ watch, settings, signal }) {
		const tab = settings.get("messages.defaultTab")
		const changed = new Map<HTMLAnchorElement, string>()

		watch<HTMLAnchorElement>('a[href*="/my/messages"]', (link) => {
			const href = link.getAttribute("href") ?? ""

			if (INBOX.test(href) && link.closest(NAV)) {
				changed.set(link, href)
				link.setAttribute("href", href.replace(/inbox$/i, tab))
			}
		})

		signal.addEventListener(
			"abort",
			() => {
				for (const [link, href] of changed) {
					link.setAttribute("href", href)
				}
			},
			{ once: true },
		)
	},
})
