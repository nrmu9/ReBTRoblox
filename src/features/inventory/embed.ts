import { onDomChanged } from "@/dom/util"
import { find } from "@/dom/query"
import { defineFeature, type FeatureContext } from "@/runtime/define"
import { ready } from "@/util"

// Matches the frame in src/features/profile/layout/embedInventory.ts.
const FRAME = "iframe#btr-injected-inventory"

const embedFrame = (): HTMLIFrameElement | null => {
	if (window.parent === window) {
		return null
	}

	const frame = find(window.top!.document, FRAME)
	return frame?.contentWindow === window ? frame : null
}

// The frame's sandbox blocks top navigation to stop the frame buster. The profile follows its links instead.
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

		// Category tabs change only the hash and stay in the frame.
		if (url.origin !== location.origin || (url.pathname === location.pathname && url.hash)) {
			return
		}

		ev.preventDefault()
		window.parent.postMessage({ btrInventoryNavigate: url.href }, location.origin)
	})

// Keeps the frame as tall as its page so the profile shows no scrollbar.
const fitHeight = async (ctx: FeatureContext, frame: HTMLIFrameElement) => {
	const body = await ctx.waitFor("body")

	if (!body) {
		return
	}

	body.classList.add("btr-embed")

	let lastHeight: string | undefined

	const updateHeight = () => {
		const height = `${body.clientHeight}px`
		if (lastHeight !== height) {
			lastHeight = frame.style.height = height
		}
	}

	ready(() => {
		if (ctx.signal.aborted) {
			return
		}

		const observer = new ResizeObserver(updateHeight)
		observer.observe(body)
		ctx.signal.addEventListener("abort", () => observer.disconnect(), { once: true })
	})

	const chat = await ctx.waitFor("#chat-container", { root: body })
	chat?.remove()
}

// Roblox's frame buster and console warning are inline scripts. They are removed before they run.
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

/** The inventory inside the profile's frame. */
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
