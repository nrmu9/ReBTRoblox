import { deferredPromise } from "@/util/deferred"
import type { DeferredPromise } from "@/util/deferred"
import { setImmediate } from "@/dom/util"
import { IS_BACKGROUND_PAGE, IS_CHROME } from "@/platform/env"
import { backgroundScript, contentScript } from "@/platform/messaging"
import { RULE_IDS } from "@/platform/netRules"
import type { BlogPost } from "@/platform/messages"
import type { LoadedSetting } from "@/platform/settings/types"

/** What the background hands every tab before it can answer messages. */
export interface SharedValues {
	version: number
	blogfeed?: BlogPost[]
	/** The settings that aren't private, by group then name. */
	settings?: Record<string, Record<string, LoadedSetting>>
}

type SharedKey = Exclude<keyof SharedValues, "version">

// Firefox only; @types/chrome types browser as chrome, which has no contentScripts.
interface FirefoxBrowser {
	contentScripts: {
		register(details: Record<string, unknown>): Promise<{ unregister(): void }>
	}
}

export const SHARED_DATA = {
	payloadIndex: undefined as number | undefined,
	payloadScripts: [] as { unregister: () => void }[],
	payloadPromise: undefined as DeferredPromise | undefined,
	_loadPromise: deferredPromise(),
	_loaded: false,

	lastDataString: null as string | null,
	data: { version: 1 } as SharedValues,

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

			for (const script of this.payloadScripts) {
				script.unregister()
			}
			this.payloadScripts = []

			// Firefox gives the manifest's script paths back in its own form, not as written.
			const entries = (chrome.runtime.getManifest().content_scripts ?? []).filter((entry) =>
				entry.js?.some((file) => file.endsWith("js/content.js")),
			)

			if (!entries.length) {
				console.error("[btr] no content script entry to give the settings to")
				return
			}

			// One per entry: they differ in frames, and the frame pages' entries are excluded from the rest.
			for (const entry of entries) {
				void (browser as unknown as FirefoxBrowser).contentScripts
					.register({
						matches: entry.matches ?? [],
						// Firefox refuses an empty list.
						...(entry.exclude_matches?.length && { excludeMatches: entry.exclude_matches }),
						js: [
							{
								code: `const SHARED_DATA_PAYLOAD = ${dataString}; window.ReBTRoblox?.SHARED_DATA?.payloadPromise?.$resolve()`,
							},
						],
						allFrames: entry.all_frames,
						runAt: entry.run_at,
					})
					.then((payloadScript) => {
						if (this.payloadIndex === thisIndex) {
							this.payloadScripts.push(payloadScript)
						} else {
							payloadScript.unregister()
						}
					})
			}
		}
	},

	get<K extends SharedKey>(key: K): SharedValues[K] {
		return this.data[key]
	},

	set<K extends SharedKey>(key: K, value: SharedValues[K]) {
		this.data[key] = value

		if (IS_BACKGROUND_PAGE && this._loaded) {
			setImmediate(() => this.updateData())
		}
	},

	load(fn: () => void) {
		void this._loadPromise.then(fn)
	},

	async init() {
		if (IS_BACKGROUND_PAGE) {
			contentScript.listenAll({
				getSharedData: (_, respond) => {
					respond(this.data)
				},
			})

			this._loaded = true
			this._loadPromise.$resolve()
			return
		}

		if (IS_CHROME) {
			let syncLoadErrorCounter = parseInt(sessionStorage.getItem("syncLoadError") ?? "", 10)
			let dataPayload: unknown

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
				// Some browsers, Brave among them, block the request above; the background has the data.
				sessionStorage.setItem("syncLoadError", String(syncLoadErrorCounter + 1))

				dataPayload = await backgroundScript.ask("getSharedData")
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

// Published for the registered payload script, which cannot see module scope.
if (!IS_BACKGROUND_PAGE) {
	window.ReBTRoblox = Object.assign(window.ReBTRoblox ?? {}, { SHARED_DATA })
}

if (IS_BACKGROUND_PAGE) {
	SHARED_DATA.init()
}
