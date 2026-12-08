import { mark } from "@/dev/perf"

if (
	document.contentType === "text/html" &&
	location.protocol !== "blob" &&
	document.readyState === "loading" &&
	!document.documentElement.getAttribute("btr-loaded")
) {
	mark("content")
	document.documentElement.setAttribute("btr-loaded", "true")

	// The sandboxed inventory frame's frame buster throws. main.js loads too late to stop it.
	let frame: Element | null = null
	try {
		frame = window.frameElement
	} catch {}

	if (frame?.id === "btr-injected-inventory") {
		const disarm = (node: Node) => {
			const script = node instanceof Text ? node.parentElement : node

			if (
				script instanceof HTMLScriptElement &&
				!script.src &&
				script.textContent?.includes("top.location")
			) {
				script.type = "text/plain"
				return true
			}

			return false
		}

		const observer = new MutationObserver((records) => {
			for (let i = 0; i < records.length; i++) {
				const added = records[i]?.addedNodes ?? []

				for (let j = 0; j < added.length; j++) {
					const node = added[j]

					if (node && disarm(node)) {
						observer.disconnect()
						return
					}
				}
			}
		})

		observer.observe(document, { childList: true, subtree: true })
		document.addEventListener("DOMContentLoaded", () => observer.disconnect(), { once: true })
	}

	// dev/build.js wraps main.js in a check for this.
	;(globalThis as { __btrStart?: boolean }).__btrStart = true
}
