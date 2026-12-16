import { defineFeature } from "@/runtime/define"
import { canViewInventory } from "@/features/profile/userData"
import { html } from "@/dom/html"
import { ready } from "@/util"
import { req } from "@/dom/query"
import { EMPTY_NOTE } from "@/features/profile/layout/template"
import { field } from "@/api/check"
import { toUserId } from "@/api/ids"

/** Px below the view the frame starts to load at. */
const NEAR = 600
/** Ms the section stays near without scrolling before it counts. The profile is short until its sections fill in. */
const SETTLE = 1500

const comesNear = (element: Element, signal: AbortSignal) =>
	new Promise<void>((resolve) => {
		let timer: ReturnType<typeof setTimeout> | undefined

		const observer = new IntersectionObserver(
			(entries) => {
				clearTimeout(timer)

				if (entries.at(-1)?.isIntersecting) {
					timer = setTimeout(done, window.scrollY > 0 ? 0 : SETTLE)
				}
			},
			{ rootMargin: `${NEAR}px 0px` },
		)

		const stop = () => {
			clearTimeout(timer)
			observer.disconnect()
		}

		const done = () => {
			stop()
			resolve()
		}

		observer.observe(element)
		signal.addEventListener("abort", stop, { once: true })
	})

/** Their inventory page in a frame at the bottom of ReBTRoblox's layout. */
export const embedInventoryFeature = defineFeature({
	id: "embedInventory",
	settings: ["profile.enabled", "profile.embedInventoryEnabled"],
	pages: "profile",
	live: false,
	async run(ctx) {
		const userId = toUserId(Number.parseInt(ctx.params[0] ?? "", 10))
		const section = Number.isSafeInteger(userId)
			? await ctx.waitFor(".btr-profile-container div.btr-profile-inventory")
			: null

		if (!section) {
			return
		}

		section.style.display = ""

		ready(async () => {
			const placeholder = req(section, ".placeholder-inventory")

			// The frame is a whole page of its own, with over a hundred requests.
			await comesNear(section, ctx.signal)

			// If Roblox doesn't answer, the frame loads as usual and shows whichever it is.
			if ((await canViewInventory(userId)) === false) {
				placeholder.replaceWith(html`<div class="${EMPTY_NOTE}">This inventory is private</div>`)
				return
			}

			// The inventory page busts out of frames, so the frame may not navigate the tab at all.
			const iframe = html<HTMLIFrameElement>`<iframe
				id="btr-injected-inventory"
				src="/users/${userId}/inventory"
				scrolling="no"
				sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
			></iframe>`

			ctx.on(window, "message", (ev: MessageEvent<unknown>) => {
				if (ev.origin !== location.origin || ev.source !== iframe.contentWindow) {
					return
				}

				const href = field(ev.data, "btrInventoryNavigate")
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
