import { defineFeature, type FeatureContext } from "@/runtime/define"
import { observe } from "@/dom/watch"

const isMinimized = ({ settings }: FeatureContext) =>
	!settings.get("general.hideChat") && settings.get("general.smallChatButton")

const applyClasses = (ctx: FeatureContext) => {
	document.body?.classList.toggle("btr-hide-chat", ctx.settings.get("general.hideChat"))
	document.body?.classList.toggle("btr-minimize-chat", isMinimized(ctx))
}

/** Open chats sit against the full width even when the list collapses, and :has() can't nest. */
const watchCollapse = (root: HTMLElement, signal: AbortSignal) => {
	let section: Element | null = null
	let sectionWatch: AbortController | null = null

	const update = () => {
		const list = root.querySelector(":scope > section")

		if (list !== section) {
			sectionWatch?.abort()
			section = list
			sectionWatch = null

			if (list) {
				sectionWatch = new AbortController()
				observe(list, { childList: true }, update, {
					signal: AbortSignal.any([signal, sectionWatch.signal]),
				})
			}
		}

		root.classList.toggle("btr-chat-collapsed", !!list && list.childElementCount < 2)
	}

	observe(root, { childList: true }, update, { signal })
	update()
}

/** Hides or shrinks Roblox's chat button by body classes, which css reads. */
export const chatLayoutFeature = defineFeature({
	id: "chatLayout",
	pages: "www",
	run(ctx) {
		let root: HTMLElement | null = null
		let collapse: AbortController | null = null

		// The collapsed class is only read while the button is minimized.
		const apply = () => {
			applyClasses(ctx)

			if (!root || !isMinimized(ctx)) {
				collapse?.abort()
				collapse = null
			} else if (!collapse) {
				collapse = new AbortController()
				watchCollapse(root, AbortSignal.any([ctx.signal, collapse.signal]))
			}
		}

		void ctx.waitFor("body #chat-container").then((container) => container && apply())

		ctx.watch<HTMLElement>("body .react-chat-root", (found) => {
			if (found !== root) {
				collapse?.abort()
				collapse = null
				root = found
			}

			apply()
		})

		ctx.onSettingChange("general.hideChat", apply)
		ctx.onSettingChange("general.smallChatButton", apply)

		apply()
	},
})
