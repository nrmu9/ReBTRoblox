import { defineFeature } from "@/core/features/define"
import { html } from "@/core/html"
import { ready } from "@/core/util"
import { RobloxApi } from "@/rbx/RobloxApi"
import { req } from "@/core/query"

/** Their inventory page in a frame at the bottom of ReBTRoblox's layout. */
export const embedInventoryFeature = defineFeature({
	id: "embedInventory",
	settings: ["profile.enabled", "profile.embedInventoryEnabled"],
	pages: "profile",
	live: false,
	async run(ctx) {
		const userId = Number.parseInt(ctx.params[0] ?? "", 10)
		const section = Number.isSafeInteger(userId)
			? await ctx.waitFor<HTMLElement>(".btr-profile-container .btr-profile-inventory")
			: null

		if (!section) {
			return
		}

		section.style.display = ""

		ready(async () => {
			const placeholder = req(section, ".placeholder-inventory")

			// If Roblox doesn't answer, the frame loads as usual and shows whichever it is.
			if ((await RobloxApi.inventory.canViewInventory(userId)) === false) {
				placeholder.replaceWith(
					html`<div class="section-content-off btr-section-content-off">
						This inventory is private
					</div>`,
				)
				return
			}

			// The inventory page busts out of frames, so the frame may not navigate the tab at all.
			const iframe = html<HTMLIFrameElement>`<iframe
				id="btr-injected-inventory"
				src="/users/${userId}/inventory"
				scrolling="no"
				sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
			></iframe>`

			ctx.on(window, "message", (ev) => {
				if (ev.origin !== location.origin || ev.source !== iframe.contentWindow) {
					return
				}

				const href = ev.data?.btrInventoryNavigate
				if (typeof href !== "string") {
					return
				}

				const url = new URL(href, location.href)
				if (url.origin === location.origin) {
					location.assign(url.href)
				}
			})

			placeholder.replaceWith(iframe)
		})
	},
})
