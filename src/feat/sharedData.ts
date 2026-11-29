import { deferredPromise } from "@/core/deferred"
import type { DeferredPromise } from "@/core/deferred"
import { setImmediate } from "@/core/dom"
import { IS_BACKGROUND_PAGE, IS_CHROME } from "@/core/env"
import { backgroundScript, contentScript } from "@/core/messaging"
import { RULE_IDS } from "@/core/netRules"

// Firefox only. @types/chrome types browser as chrome now, which has no
// contentScripts, so the part used here is declared rather than cast to any.
interface FirefoxBrowser {
	contentScripts: {
		register(details: Record<string, unknown>): Promise<{ unregister(): void }>
	}
}

export const SHARED_DATA = {
	payloadIndex: undefined as number | undefined,
	payloadScript: undefined as { unregister: () => void } | null | undefined,
	payloadPromise: undefined as DeferredPromise | undefined,
	_loadPromise: deferredPromise(),
	_loaded: false,

	lastDataString: null as string | null,
	data: { version: 1 },

	updateData() {
		const dataString = JSON.stringify(this.data)

		if (this.lastDataString === dataString) {
			return
		}
		this.lastDataString = dataString

		if (IS_CHROME) {
			const url = new URL("data:,")
			url.searchParams.set("data", dataString)

			chrome.declarativeNetRequest.updateDynamicRules({
				removeRuleIds: [RULE_IDS.sharedData],
				addRules: [
					{
						action: { type: "redirect", redirect: { url: url.toString() } },
						// Any roblox.com address, as the pages on web. and create. ask their own.
						condition: { urlFilter: "||roblox.com/?btr_settings|" },
						id: RULE_IDS.sharedData,
					},
				],
			})
		} else {
			const thisIndex = (this.payloadIndex = (this.payloadIndex || 0) + 1)

			if (this.payloadScript) {
				this.payloadScript.unregister()
				this.payloadScript = null
			}

			// Wherever content.js runs, so the settings are there first. Firefox
			// gives the manifest's script paths back in its own form, not as written.
			const entries = (chrome.runtime.getManifest().content_scripts ?? []).filter((entry) =>
				entry.js?.some((file) => file.endsWith("js/content.js")),
			)

			if (!entries.length) {
				console.error("[btr] no content script entry to give the settings to")
				return
			}

			const details = entries[0]

			;(browser as unknown as FirefoxBrowser).contentScripts
				.register({
					matches: [...new Set(entries.flatMap((entry) => entry.matches ?? []))],
					excludeMatches: [...new Set(entries.flatMap((entry) => entry.exclude_matches ?? []))],
					js: [
						{
							code: `const SHARED_DATA_PAYLOAD = ${dataString}; window.ReBTRoblox?.SHARED_DATA?.payloadPromise?.$resolve()`,
						},
					],
					allFrames: details.all_frames,
					runAt: details.run_at,
				})
				.then((payloadScript: any) => {
					if (this.payloadIndex === thisIndex) {
						this.payloadScript = payloadScript
					} else {
						payloadScript.unregister()
					}
				})
		}
	},

	get(key: string) {
		return (this.data as Record<string, any>)[key]
	},

	set(key: string, value: any) {
		;(this.data as Record<string, any>)[key] = value

		if (IS_BACKGROUND_PAGE && this._loaded) {
			setImmediate(() => this.updateData())
		}
	},

	load(fn: (...args: any[]) => void) {
		this._loadPromise.then(fn)
	},

	async init() {
		if (IS_BACKGROUND_PAGE) {
			contentScript.listen({
				getSharedData: (_: any, respond: (value?: any) => void) => {
					respond(this.data)
				},
			})

			this._loaded = true
			this._loadPromise.$resolve()
			return
		}

		if (IS_CHROME) {
			let syncLoadErrorCounter = parseInt(sessionStorage.getItem("syncLoadError") ?? "", 10)
			let dataPayload

			if (!Number.isSafeInteger(syncLoadErrorCounter)) {
				syncLoadErrorCounter = 0
			}

			if (syncLoadErrorCounter < 3) {
				const request = new XMLHttpRequest()
				// The page's own address: anywhere else is cross origin and fails.
				request.open("HEAD", "/?btr_settings", false)

				try {
					request.send()
					dataPayload = JSON.parse(new URL(request.responseURL).searchParams.get("data") ?? "null")
				} catch (ex) {}
			}

			if (dataPayload instanceof Object) {
				sessionStorage.removeItem("syncLoadError")
			} else {
				// Some browsers, Brave among them, block the request above. The
				// background has the same data, so nothing is lost but a moment.
				sessionStorage.setItem("syncLoadError", String(syncLoadErrorCounter + 1))

				dataPayload = await new Promise((resolve) =>
					backgroundScript.send("getSharedData", (data: any) => resolve(data)),
				)
			}

			Object.assign(this.data, dataPayload)
		} else {
			if (typeof SHARED_DATA_PAYLOAD === "undefined") {
				this.payloadPromise = deferredPromise()
				await this.payloadPromise
			}

			Object.assign(this.data, SHARED_DATA_PAYLOAD)
		}

		this._loaded = true
		this._loadPromise.$resolve()
	},
}

// Published so the registered payload script, which cannot see module scope,
// can resolve payloadPromise once it defines SHARED_DATA_PAYLOAD.
if (!IS_BACKGROUND_PAGE) {
	window.ReBTRoblox = Object.assign(window.ReBTRoblox ?? {}, { SHARED_DATA })
}

if (IS_BACKGROUND_PAGE) {
	SHARED_DATA.init()
}
