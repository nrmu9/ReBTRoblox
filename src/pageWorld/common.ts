import type { FriendAction } from "@/platform/messages"
import type { InjectedTable } from "@/pageWorld/functions"
import { settings, IS_DEV_MODE, RobuxToCash } from "@/pageWorld/state"
import { parseJson } from "@/platform/settings/json"
import { readSavedExperiments } from "@/features/settingsPanel/savedExperiments"
import { onSet, hijackFunction, hijackXHR } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook, type Wrapped } from "@/pageWorld/react"
import { fiberOf, fields, type PageFn } from "@/pageWorld/types"
import { HYDRATED, HYDRATION_GIVE_UP, isNewShell } from "@/dom/hydration"
import { Presence } from "@/api/enums"

/** Adds the robux in a label's text, in the page's chosen currency, after it. */
const appendCash = (className: string) => (elem: Wrapped) => {
	const originalText = elem[0].props.children
	if (typeof originalText !== "string") {
		return
	}

	const robux = parseInt(originalText.replace(/\D/g, ""), 10)

	if (Number.isSafeInteger(robux) && RobuxToCash.isEnabled()) {
		const cash = RobuxToCash.convert(robux)

		elem.append(
			reactHook.createElement("span", {
				className,
				children: ` (${cash})`,
			}),
		)
	}
}

const ROBLOX_LINK = /https?:\/\/(?:[\w-]+\.)*roblox\.com(?:\/[^\s<>"']*)?/gi

/** Roblox addresses in an element's text become links, as Roblox's own linkify plugin does. */
const linkifyText = (root: Element) => {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
	const texts: Text[] = []

	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		if (!node.parentElement?.closest("a") && ROBLOX_LINK.test(node.nodeValue ?? "")) {
			texts.push(node as Text)
		}
		ROBLOX_LINK.lastIndex = 0
	}

	for (const text of texts) {
		const value = text.nodeValue ?? ""
		const parts: Node[] = []
		let last = 0

		for (const match of value.matchAll(ROBLOX_LINK)) {
			const link = document.createElement("a")
			link.className = "text-link"
			link.href = match[0]
			link.textContent = match[0]
			parts.push(document.createTextNode(value.slice(last, match.index)), link)
			last = match.index + match[0].length
		}

		parts.push(document.createTextNode(value.slice(last)))
		text.replaceWith(...parts)
	}
}

// Suspense and Activity keep their server HTML until they hydrate, which is often after the rest.
const DEHYDRATABLE = new Set([13, 31])

const stillDehydrated = (header: Element): boolean => {
	let top = fiberOf(header)
	while (top?.return) {
		top = top.return
	}

	const root = fields(fields(fields(top)?.["stateNode"])?.["current"])
	if (!root || fields(root["memoizedState"])?.["isDehydrated"]) {
		return true
	}

	const stack = [root]
	for (let fiber = stack.pop(); fiber; fiber = stack.pop()) {
		if (DEHYDRATABLE.has(fiber["tag"] as number) && fields(fiber["memoizedState"])?.["dehydrated"]) {
			return true
		}

		const child = fields(fiber["child"])
		const sibling = fields(fiber["sibling"])
		if (child) {
			stack.push(child)
		}
		if (sibling) {
			stack.push(sibling)
		}
	}

	return false
}

export const commonFunctions = {
	// Only the page can see react's hydration marks. See src/dom/hydration.ts.
	markHydrated: () => {
		const started = Date.now()
		let done = false
		let scheduled = false

		const taken = (element: Element | null | undefined) => !!element && !!fiberOf(element)

		const stop = () => {
			done = true
			clearInterval(backup)
			stopCommits()
		}

		const mark = (value: string, delay: number) => {
			stop()
			setTimeout(() => document.documentElement.setAttribute(HYDRATED, value), delay)
		}

		const check = () => {
			scheduled = false

			if (done) {
				return
			}

			const body = document.body

			// The old shell renders in the browser and never hydrates.
			if (
				body?.classList.contains("rbx-body") ||
				(document.readyState !== "loading" && !isNewShell())
			) {
				stop()
				return
			}

			const header = document.querySelector("#header")
			const main = header?.closest("main")
			const all = main?.getElementsByTagName("*")

			// React still drops nodes it didn't render just after the last one hydrates.
			if (
				header &&
				taken(header) &&
				all?.length &&
				taken(all[all.length - 1]) &&
				!stillDehydrated(header)
			) {
				reactHook.hydrated = true
				mark("", 300)
			} else if (Date.now() - started > HYDRATION_GIVE_UP) {
				mark("timeout", 0)
			}
		}

		const schedule = () => {
			if (!scheduled && !done) {
				scheduled = true
				setTimeout(check, 50)
			}
		}

		const stopCommits = reactHook.onCommit(schedule)
		// For pages whose commits don't reach the DevTools hook.
		const backup = setInterval(check, 250)
		document.addEventListener("DOMContentLoaded", schedule, { once: true })
		check()
	},

	// With bubbles, the copy reaches react's root listener, which onClick handlers need.
	redirectEvents: (fromSelector: string, toSelector: string, bubbles = false) => {
		const from = document.querySelector(fromSelector)
		const to = document.querySelector(toSelector)

		if (!from || !to) {
			console.warn("[btr] could not redirect events", fromSelector, toSelector)
			return
		}

		// React attaches scroll, media and load listeners to the element itself, so they need no copy.
		const events = [
			"click",
			"auxclick",
			"dblclick",
			"contextmenu",
			"mousedown",
			"mouseup",
			"mouseover",
			"mouseout",
			"pointerdown",
			"pointerup",
			"pointercancel",
			"pointerover",
			"pointerout",
			"keydown",
			"keyup",
			"keypress",
			"focusin",
			"focusout",
			"input",
			"change",
			"transitionend",
			"animationend",
		]

		const passiveEvents = ["touchstart", "touchmove", "touchend", "touchcancel"]

		const methods = [
			"stopImmediatePropagation",
			"stopPropagation",
			"preventDefault",
			"getModifierState",
			"composedPath",
		] as const

		const redirected = new WeakSet<Event>()

		const callback = (event: Event) => {
			// A clone re-enters this capture listener if `to` is inside `from`.
			if (redirected.has(event)) {
				return
			}

			const clone = new (event.constructor as new (type: string, init: object) => Event)(
				event.type,
				new Proxy(event, {
					get(target, prop) {
						return prop === "bubbles"
							? bubbles && target.bubbles
							: (target as unknown as Record<string | symbol, unknown>)[prop]
					},
				}),
			)

			Object.defineProperties(clone, {
				target: { value: event.target },
				bubbles: { value: event.bubbles },
			})

			const cloned = clone as unknown as Record<string, PageFn>
			const original = event as unknown as Record<string, PageFn>

			for (const method of methods) {
				const own = cloned[method]

				if (typeof own === "function") {
					cloned[method] = function (this: unknown, ...args: unknown[]) {
						if (this !== clone) {
							return own.apply(this, args)
						}

						own.apply(this, args)
						return (original[method] as PageFn).apply(event, args)
					}
				}
			}

			redirected.add(clone)

			if (!to.dispatchEvent(clone)) {
				event.preventDefault()
			}
		}

		for (const event of events) {
			from.addEventListener(event, callback, { capture: true })
		}

		for (const event of passiveEvents) {
			from.addEventListener(event, callback, { capture: true, passive: true })
		}
	},
	initReactRobuxToCash: () => {
		reactHook.inject(".text-robux-lg", appendCash("btr-robuxToCash-big"))
		reactHook.inject(".text-robux-tile", appendCash("btr-robuxToCash-tile"))
		reactHook.inject(".text-robux", appendCash("btr-robuxToCash"))

		reactHook.inject(".icon-robux-container", (elem) => {
			const child = elem.find((x) => "amount" in x.props)

			if (child && RobuxToCash.isEnabled()) {
				const cash = RobuxToCash.convert((child[0].props["amount"] ?? 0) as number)

				child.after(
					reactHook.createElement("span", {
						className: "btr-robuxToCash",
						children: ` (${cash})`,
					}),
				)

				return
			}
		})
	},
	// Roblox's friendship events don't say which side ended it.
	friendActions: () => {
		const ACTIONS: Array<[RegExp, FriendAction]> = [
			[/^https:\/\/friends\.roblox\.com\/v\d+\/users\/(\d+)\/unfriend$/i, "unfriend"],
			[/^https:\/\/friends\.roblox\.com\/v\d+\/users\/(\d+)\/request-friendship$/i, "request"],
			[/^https:\/\/friends\.roblox\.com\/v\d+\/users\/(\d+)\/accept-friend-request$/i, "accept"],
			[/^https:\/\/friends\.roblox\.com\/v\d+\/users\/(\d+)\/decline-friend-request$/i, "decline"],
			[/^https:\/\/friends\.roblox\.com\/v\d+\/user\/friend-requests\/decline-all$/i, "declineAll"],
			[/^https:\/\/apis\.roblox\.com\/user-blocking-api\/v\d+\/users\/(\d+)\/block-user$/i, "block"],
			[
				/^https:\/\/apis\.roblox\.com\/user-blocking-api\/v\d+\/users\/(\d+)\/unblock-user$/i,
				"unblock",
			],
		]

		hijackXHR((request) => {
			if (String(request.method).toUpperCase() !== "POST") {
				return
			}

			for (const [pattern, action] of ACTIONS) {
				const match = String(request.url).match(pattern)

				if (match) {
					contentScript.send("ownFriendAction", Number(match[1] ?? 0), action)
					return
				}
			}
		})
	},
	robloxResponses: () => {
		const PATTERNS = [
			/^https:\/\/presence\.roblox\.com\/v1\/presence\/users$/i,
			/^https:\/\/groups\.roblox\.com\/v1\/users\/\d+\/groups\/roles(?:\?|$)/i,
			/^https:\/\/games\.roblox\.com\/v1\/games\?universeIds=/i,
			/^https:\/\/groups\.roblox\.com\/v1\/groups\/\d+$/i,
			/^https:\/\/catalog\.roblox\.com\/v1\/favorites\/(?:assets|bundles)\/\d+\/count$/i,
			/^https:\/\/economy\.roblox\.com\/v1\/users\/\d+\/currency(?:\?|$)/i,
			/^https:\/\/friends\.roblox\.com\/v1\/my\/friends\/requests(?:\?|$)/i,
			/^https:\/\/badges\.roblox\.com\/v1\/universes\/\d+\/badges\?/i,
			/^https:\/\/catalog\.roblox\.com\/v1\/catalog\/items\/\d+\/details\?/i,
			/^https:\/\/apis\.roblox\.com\/virtual-events\/v1\/universes\/\d+\/virtual-events\?/i,
		]

		// The content script can start listening after the first responses arrive.
		const kept: Array<[string, unknown]> = []

		hijackXHR((request) => {
			if (!PATTERNS.some((pattern) => pattern.test(request.url))) {
				return
			}

			request.onRead.push((json) => {
				kept.push([request.url, json])
				if (kept.length > 40) {
					kept.shift()
				}

				contentScript.send("robloxResponse", request.url, json)
			})
		})

		contentScript.listen("replayRobloxResponses", () => {
			for (const [url, json] of kept) {
				contentScript.send("robloxResponse", url, json)
			}
		})

		// Pushes without a report make Roblox fetch it, which the hook above passes on.
		let tries = 0
		const subscribe = () => {
			const client = window.Roblox?.RealTime?.Factory?.GetClient?.()

			if (!client) {
				if (++tries < 30) {
					setTimeout(subscribe, 1000)
				}
				return
			}

			client.Subscribe("PresenceBulkNotifications", (notifications) => {
				const presences: unknown[] = []
				const starts: Record<number, number> = {}

				for (const item of Array.isArray(notifications) ? notifications : []) {
					const notification = fields(item)
					const report = fields(notification?.["PresenceReport"])

					if (!notification || notification["Type"] !== "PresenceChanged" || !report) {
						continue
					}

					const userId = notification["UserId"]

					presences.push({ ...report, userId: report["userId"] ?? userId })

					// Going offline starts now, not when the last session did.
					starts[userId as number] =
						(report["userPresenceType"] as number) > Presence.Offline
							? Date.parse(notification["SessionStarted"] as string) || Date.now()
							: Date.now()
				}

				if (presences.length) {
					contentScript.send("robloxPresenceLive", presences, starts)
				}
			})

			// The background can't open this connection itself.
			client.Subscribe("FriendshipNotifications", (notifications) => {
				const list = (Array.isArray(notifications) ? notifications : [notifications]).map(
					(item: unknown) => {
						const notification = fields(item)
						const eventArgs = fields(notification?.["EventArgs"])

						return {
							Type: notification?.["Type"],
							EventArgs: {
								UserId1: eventArgs?.["UserId1"],
								UserId2: eventArgs?.["UserId2"],
							},
						}
					},
				)

				contentScript.send("robloxFriendshipLive", list)
			})
		}

		subscribe()
	},
	experiments: () => {
		const forcedExperiments = (experiment: string): Record<string, unknown> => {
			const game = settings.gamedetails

			if (
				experiment === "Website.GameDetails" &&
				game?.enabled !== false &&
				game?.previewVideos === "hidden"
			) {
				return { IsGamePreviewVideoEnabled: false }
			}

			return {}
		}

		type Values = Record<string, unknown>

		const modified: Record<string, Values> = {}
		const initial: Record<string, Values> = {}
		const layers: Record<string, Values[]> = {}

		const modify = (experiment: string, key: string, value: unknown) => {
			const values = (modified[experiment] ??= {})

			if (typeof value === "string") {
				try {
					values[key] = JSON.parse(value)
				} catch (ex) {
					delete values[key]
				}
			} else {
				delete values[key]
			}

			const shown = layers[experiment]

			if (shown) {
				const modifiedValue = key in values ? values[key] : value

				for (const layer of shown) {
					layer[key] = modifiedValue
				}
			}
		}

		contentScript.listen("updateExperiment", modify)

		const saved = parseJson(settings.general?.experiments, readSavedExperiments, {})

		for (const [experiment, values] of Object.entries(saved)) {
			for (const [key, value] of Object.entries(values)) {
				modify(experiment, key, value)
			}
		}

		const populate = (experiment: string, key: string | symbol, value: unknown) => {
			if (typeof key === "symbol" || key === "then" || key === "toJSON") {
				return
			}

			const seen = (initial[experiment] ??= {})
			if (key in seen) {
				return
			}

			seen[key] = value
			contentScript.send("populateExperiment", experiment, key, value)
		}

		onSet<object>(window, "Roblox", (Roblox) => {
			onSet<object>(Roblox, "ExperimentationService", (ExperimentationService) => {
				hijackFunction(ExperimentationService, "getAllValuesForLayer", (target, thisArg, args) => {
					let result = target.apply(thisArg, args)

					if (result instanceof Promise) {
						const experiment = args[0] as string

						result = result.then((layer: Values) => {
							try {
								for (const [key, value] of Object.entries(layer)) {
									populate(experiment, key, value)
								}

								;(layers[experiment] ??= []).push(layer)

								// A value set in the experiment editor still wins.
								for (const [key, value] of Object.entries(forcedExperiments(experiment))) {
									if (!(key in (modified[experiment] ?? {}))) {
										layer[key] = value
									}
								}

								const values = modified[experiment]

								if (values) {
									for (const [key, modifiedValue] of Object.entries(values)) {
										layer[key] = modifiedValue
									}
								}

								return new Proxy(layer, {
									get(target, key) {
										populate(experiment, key, undefined)
										return target[key as string]
									},
								})
							} catch (ex) {
								if (IS_DEV_MODE) {
									console.error(ex)
								}
							}

							return layer
						})
					}

					return result
				})
			})
		})
	},
	hijackAuth: () => {
		let didSendFirstAuth = false

		hijackXHR((request) => {
			if (
				!didSendFirstAuth &&
				request.method === "GET" &&
				request.url === `https://users.roblox.com/v1/users/authenticated`
			) {
				request.onRead.push((json) => {
					if (!didSendFirstAuth) {
						didSendFirstAuth = true
						contentScript.send("onFirstAuth", json)
					}
				})
			}
		})
	},
	money: () => {
		reactHook.inject(".balance-label.icon-robux-container", (elem) => {
			const first = (elem[0].props.children as unknown[])[0] as
				{ props: { children: unknown } } | undefined
			const list = first?.props.children

			if (Array.isArray(list)) {
				const robux = parseInt((list.at(-1) as string).replace(/\D/g, ""), 10)

				if (Number.isSafeInteger(robux) && RobuxToCash.isEnabled()) {
					const cash = RobuxToCash.convert(robux)

					list.push(
						reactHook.createElement("span", {
							className: "btr-robuxToCash",
							children: ` (${cash})`,
						}),
					)
				}
			}
		})
	},
	linkify: (selector: string) => {
		const elements = document.querySelectorAll(selector)
		const found = window.jQuery?.(elements) as Partial<RobloxJQuery> | undefined

		if (typeof found?.linkify === "function") {
			found.linkify()
			return
		}

		for (const element of elements) {
			linkifyText(element)
		}
	},
} satisfies InjectedTable
