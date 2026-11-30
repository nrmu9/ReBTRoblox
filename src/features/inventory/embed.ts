import { onDomChanged, setImmediate } from "@/dom/util"
import { defineFeature, type FeatureContext } from "@/runtime/define"
import { ready } from "@/util"

// The profile's own frame id (src/features/profile/layout/embedInventory.ts).
const FRAME = "#btr-injected-inventory"

const embedFrame = (): HTMLIFrameElement | null => {
	if (window.parent === window) {
		return null
	}

	const frame = window.top!.document.querySelector<HTMLIFrameElement>(FRAME)
	return frame?.contentWindow === window ? frame : null
}

// This frame may not navigate the tab (that stops the frame buster), so the profile follows it.
const followLinks = (ctx: FeatureContext) =>
	ctx.on(document, "click", (ev) => {
		if (ev.defaultPrevented || ev.button !== 0) {
			return
		}
		if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) {
			return
		}

		const link = (ev.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]")
		if (!link || (link.target && link.target !== "_self" && link.target !== "_top")) {
			return
		}

		const url = new URL(link.href, location.href)

		// Category tabs and the like change the hash and stay in the frame.
		if (url.origin !== location.origin || (url.pathname === location.pathname && url.hash)) {
			return
		}

		ev.preventDefault()
		window.parent.postMessage({ btrInventoryNavigate: url.href }, location.origin)
	})

// The frame grows with its page, so the profile shows it without a scrollbar.
const fitHeight = async (ctx: FeatureContext, frame: HTMLIFrameElement) => {
	const body = await ctx.waitFor<HTMLElement>("body")

	if (!body) {
		return
	}

	body.classList.add("btr-embed")

	let requested = false
	let lastHeight: string | undefined

	const updateHeight = () => {
		if (!requested) {
			requested = true

			setImmediate(() => {
				const height = `${body.clientHeight}px`
				if (lastHeight !== height) {
					lastHeight = frame.style.height = height
				}

				requested = false
			})
		}
	}

	ready(() => {
		if (ctx.signal.aborted) {
			return
		}

		updateHeight()
		const listener = onDomChanged(updateHeight)
		ctx.signal.addEventListener("abort", () => listener.disconnect(), { once: true })
	})

	const chat = await ctx.waitFor("#chat-container", { root: body })
	chat?.remove()
}

// Roblox's frame buster and console warning are inline scripts; removed before they run.
const removeFrameBuster = () => {
	const scripts = document.getElementsByTagName("script")
	const checked = new WeakSet()

	const checkForScripts = () => {
		for (let i = scripts.length; i--;) {
			const script = scripts[i]

			if (script && !checked.has(script)) {
				checked.add(script)

				if (script.src) {
					continue
				}

				const content = script.textContent ?? ""

				if (
					content.includes("Roblox.DeveloperConsoleWarning.showWarning()") ||
					content.match(/top.location\s*=\s*self.location/)
				) {
					script.textContent = ""
					script.remove()
				}
			}
		}
	}

	const listener = onDomChanged(checkForScripts)
	checkForScripts()

	ready(() => {
		listener.disconnect()
		checkForScripts()
	})
}

/** The inventory inside the profile's frame: no frame buster, no chat, and as tall as its page. */
export const inventoryEmbedFeature = defineFeature({
	id: "inventoryEmbed",
	pages: "inventory",
	live: false,
	run(ctx) {
		const frame = embedFrame()

		if (!frame) {
			return
		}

		followLinks(ctx)
		void fitHeight(ctx, frame)
		removeFrameBuster()
	},
})
