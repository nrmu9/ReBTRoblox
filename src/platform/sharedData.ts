import { deferredPromise } from "@/util/deferred"
import type { DeferredPromise } from "@/util/deferred"
import { setImmediate } from "@/dom/util"
import { IS_CHROME } from "@/platform/env"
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

interface Payload {
	index: number
	data: unknown
}

/** Same origin as the page. A static file is cheap for Roblox if the rule is missing. */
export const PROBE_PATH = "/robots.txt?btr_settings"
const PROBE_FILTER = `||roblox.com${PROBE_PATH}|`

let ruleWrites: Promise<void> = Promise.resolve()
let latestRuleUrl = ""
/** Dynamic rules outlive the worker. */
let ruleUrl: string | null = null

const writeRule = (url: string) => {
	latestRuleUrl = url

	ruleWrites = ruleWrites
		.then(async () => {
			if (url !== latestRuleUrl) {
				return
			}

			if (ruleUrl === null) {
				const rule = (await chrome.declarativeNetRequest.getDynamicRules()).find(
					(rule) => rule.id === RULE_IDS.sharedData,
				)
				ruleUrl = rule?.condition.urlFilter === PROBE_FILTER ? (rule.action.redirect?.url ?? "") : ""
			}

			if (ruleUrl === url) {
				return
			}

			await chrome.declarativeNetRequest.updateDynamicRules({
				removeRuleIds: [RULE_IDS.sharedData],
				addRules: [
					{
						action: { type: "redirect", redirect: { url } },
						// Any roblox.com address, as the pages on web. and create. ask their own.
						condition: { urlFilter: PROBE_FILTER },
						id: RULE_IDS.sharedData,
					},
				],
			})

			ruleUrl = url
		})
		.catch((err: unknown) => {
			ruleUrl = null
			console.warn("[btr] could not update the settings rule", err)
		})
}

const payloadOf = (): unknown => (window.ReBTRoblox?.["payload"] as Payload | undefined)?.data

export const SHARED_DATA = {
	payloadIndex: 0,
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
			writeRule(url.toString())
		} else {
			void this.registerPayload(dataString)
		}
	},

	/** Registers before unregistering so no page load misses a payload. */
	async registerPayload(dataString: string) {
		const thisIndex = ++this.payloadIndex

		// Firefox gives the manifest's script paths back in its own form, not as written.
		const entries = (chrome.runtime.getManifest().content_scripts ?? []).filter((entry) =>
			entry.js?.some((file) => file.endsWith("js/content.js")),
		)

		if (!entries.length) {
			console.error("[btr] no content script entry to give the settings to")
			return
		}

		// Old and new can both run on one page.
		const code = `{const btr = (window.ReBTRoblox ??= {}); if (!(btr.payload?.index >= ${thisIndex})) { btr.payload = { index: ${thisIndex}, data: ${dataString} }; btr.SHARED_DATA?.payloadPromise?.$resolve() }}`

		// One per entry: they differ in frames, and the frame pages' entries are excluded from the rest.
		const registered = await Promise.all(
			entries.map((entry) =>
				(browser as unknown as FirefoxBrowser).contentScripts
					.register({
						matches: entry.matches ?? [],
						// Firefox refuses an empty list.
						...(entry.exclude_matches?.length && { excludeMatches: entry.exclude_matches }),
						js: [{ code }],
						allFrames: entry.all_frames,
						runAt: entry.run_at,
					})
					.catch((err: unknown) => {
						console.error("[btr] could not register the settings payload", err)
						return null
					}),
			),
		)

		const scripts = registered.filter((script) => script !== null)

		if (this.payloadIndex !== thisIndex) {
			for (const script of scripts) {
				script.unregister()
			}
			return
		}

		const old = this.payloadScripts
		this.payloadScripts = scripts

		for (const script of old) {
			script.unregister()
		}
	},

	get<K extends SharedKey>(key: K): SharedValues[K] {
		return this.data[key]
	},

	set<K extends SharedKey>(key: K, value: SharedValues[K]) {
		this.data[key] = value

		if (__BACKGROUND__ && this._loaded) {
			setImmediate(() => this.updateData())
		}
	},

	load(fn: () => void) {
		void this._loadPromise.then(fn)
	},

	async init() {
		if (__BACKGROUND__) {
			contentScript.listenAll({
				getSharedData: (_, respond) => {
					respond(this.data)
				},
			})

			this._loaded = true
			this._loadPromise.$resolve()
			return
		}

		let dataPayload: unknown

		if (IS_CHROME) {
			let syncLoadErrorCounter = parseInt(sessionStorage.getItem("syncLoadError") ?? "", 10)

			if (!Number.isSafeInteger(syncLoadErrorCounter)) {
				syncLoadErrorCounter = 0
			}

			if (syncLoadErrorCounter < 3) {
				const request = new XMLHttpRequest()
				request.open("HEAD", PROBE_PATH, false)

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
		} else {
			dataPayload = payloadOf()

			// Missing when the page loaded before the background registered it, as on browser startup.
			if (dataPayload === undefined) {
				this.payloadPromise = deferredPromise()

				dataPayload = await Promise.race([
					this.payloadPromise.then(payloadOf),
					backgroundScript.ask("getSharedData"),
				])
			}
		}

		Object.assign(this.data, dataPayload)

		this._loaded = true
		this._loadPromise.$resolve()
	},
}

// Published for the registered payload script, which cannot see module scope.
if (!__BACKGROUND__) {
	window.ReBTRoblox = Object.assign(window.ReBTRoblox ?? {}, { SHARED_DATA })
}

if (__BACKGROUND__) {
	SHARED_DATA.init()
}
