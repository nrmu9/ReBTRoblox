import { onDomChanged, setImmediate } from "@/core/dom"
import { pageInit } from "@/core/page"
import { ready } from "@/core/util"
import { SETTINGS } from "@/feat/settings"
import { isOwnInventory } from "@/feat/inventory/removable"
import { initInventoryTools } from "@/feat/inventory/tools"
import { loadPreviewer, loggedInUserPromise } from "@/pages/common"

pageInit.inventory = () => {
	if (window.parent !== window) {
		const iframe = window.top!.document.querySelector(
			"#btr-injected-inventory",
		) as HTMLIFrameElement | null

		if (iframe?.contentWindow === window) {
			// This frame may not navigate the tab (that stops the frame buster), so the profile follows it.
			document.addEventListener("click", (ev: MouseEvent) => {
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

			document
				.$watch("body", (body: HTMLElement) => {
					body.classList.add("btr-embed")

					let requested = false
					let lastHeight: string | undefined

					const updateHeight = () => {
						if (!requested) {
							requested = true

							setImmediate(() => {
								const height = `${body.clientHeight}px`
								if (lastHeight !== height) {
									lastHeight = iframe!.style.height = height
								}

								requested = false
							})
						}
					}

					ready(() => {
						updateHeight()
						onDomChanged(updateHeight)
					})
				})
				.$then()
				.$watch("#chat-container", (chat: any) => chat.remove())

			const scripts = document.getElementsByTagName("script")
			const checked = new WeakSet()

			const checkForScripts = () => {
				for (let i = scripts.length; i--;) {
					const script = scripts[i]

					if (!checked.has(script)) {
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
	}

	if (SETTINGS.get("general.hoverPreview")) {
		loadPreviewer().then(({ HoverPreview }) => {
			HoverPreview.register(".item-card", ".item-card-thumb-container")
		})
	}

	const embedded = window.parent !== window

	if (SETTINGS.get("inventory.enabled") && SETTINGS.get("inventory.inventoryTools") && !embedded) {
		void loggedInUserPromise.then((me) => {
			if (me > 0 && isOwnInventory(location.pathname, me)) {
				initInventoryTools()
			}
		})
	}
}
