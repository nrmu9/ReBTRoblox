import { orNull, robloxRequest } from "@/api/request"
import type { InjectedTable } from "@/pageWorld/functions"
import { hijackXHR } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import { settings } from "@/pageWorld/state"
import { fields } from "@/pageWorld/types"
import { isFunction } from "@/util/unknown"
import {
	expectedPriceOf,
	isCartOrder,
	isPurchaseSuccess,
	orderHasItem,
	orderIds,
	purchaseTarget,
	standInCopies,
	waitForCopies,
	type PurchaseTarget,
} from "@/features/robux/purchaseResult"
import { SECOND } from "@/util/time"

// Roblox opens its success dialog right after the purchase answers.
const SUCCESS_WINDOW_MS = 30 * SECOND
const ANSWER_TIMEOUT_MS = 5000
// As many owned copies as Roblox's item page asks for.
const OWNED_LIMIT = 500
// The item's details can say it's owned a moment after the order answers.
const ORDER_WAITS_MS = [0, 1000, 2000, 3000, 5000]

interface Success extends PurchaseTarget {
	price: number
	at: number
}

interface Waiting {
	reload: () => void
	item: boolean | null
	content: boolean | null
	timer: ReturnType<typeof setTimeout>
}

type Setter = (value: unknown) => void

const isStatePair = (value: unknown): value is [unknown, Setter] =>
	Array.isArray(value) && typeof value[1] === "function"

interface ItemAppProps {
	targetId: unknown
	isBundle: unknown
}

/** The success dialog's props, unchecked. */
interface DialogProps {
	onDecline: () => void
	isPlace?: unknown
	isPrivateServer?: unknown
	expectedPrice?: unknown
}

interface ItemApp {
	targetId: number
	isBundle: boolean
	setDetails: Setter
	setOwned: Setter
}

let lastSuccess: Success | null = null
let itemApp: ItemApp | null = null
let nextToken = 1
const waiting = new Map<number, Waiting>()
const replacements = new WeakMap<object, () => void>()
const ours = new WeakSet<object>()

const isOn = () => settings.catalog?.buyWithoutReload !== false

const getJson = (url: string): Promise<Record<string, unknown> | undefined> =>
	orNull(robloxRequest({ url, cache: "no-store" })).then(fields)

const signedInUserId = () =>
	Number(document.querySelector<HTMLElement>(`meta[name="user-data"]`)?.dataset["userid"]) || 0

interface Refreshed {
	/** The app got the new details and copies. */
	done: boolean
	details?: Record<string, unknown>
}

/**
 * Fetches what the item page's app fetched on load, now that the item is owned, and gives it to the app.
 * With ownedOnly, details that don't say owned yet leave the page alone.
 */
const refreshItemDetails = async (ownedOnly = false): Promise<Refreshed> => {
	const app = itemApp
	const userId = signedInUserId()
	const onItsPage = new RegExp(
		`^/(?:[a-z]{2}(?:-[a-z]{2,3})?/)?(?:catalog|bundles)/${app?.targetId}(?:/|$)`,
		"i",
	)

	if (!app || !userId || !onItsPage.test(location.pathname)) {
		return { done: false }
	}

	const type = app.isBundle ? "Bundle" : "Asset"
	const details = await getJson(
		`https://catalog.roblox.com/v1/catalog/items/${app.targetId}/details?itemType=${type}`,
	)

	if (!details || details["id"] !== app.targetId) {
		return { done: false }
	}

	if (ownedOnly && details["owned"] !== true) {
		return { done: false, details }
	}

	const collectibleItemId = details["collectibleItemId"]

	const getOwned = async (): Promise<unknown[] | null> => {
		if (typeof collectibleItemId === "string") {
			const json = await getJson(
				`https://apis.roblox.com/marketplace-sales/v1/item/${encodeURIComponent(collectibleItemId)}/resellable-instances?cursor=&ownerType=User&ownerId=${userId}&limit=${OWNED_LIMIT}`,
			)
			const instances = json?.["itemInstances"]
			return Array.isArray(instances)
				? instances.map((instance: unknown) => ({ collectibleItemInstance: instance }))
				: null
		}

		const json = await getJson(
			`https://inventory.roblox.com/v1/users/${userId}/items/${type}/${app.targetId}`,
		)
		const data = json?.["data"]
		return Array.isArray(data) ? data : null
	}

	const owned = await getOwned()

	if (!owned || itemApp !== app) {
		return { done: false, details }
	}

	app.setDetails(details)
	// The new copy can reach the inventory long after the details say it's owned, and the buy buttons go by the copies.
	app.setOwned(owned.length ? owned : (standInCopies(details, type) ?? owned))

	if (details["owned"] === true && owned.length === 0) {
		void waitForCopies(getOwned, () => itemApp === app && onItsPage.test(location.pathname)).then(
			(copies) => copies && app.setOwned(copies),
		)
	}

	return { done: true, details }
}

// Roblox's cart only refreshes the balance after its checkout, so the item's page kept its buy buttons.
const refreshAfterOrder = async (ids: Set<string>) => {
	for (const wait of ORDER_WAITS_MS) {
		await new Promise((resolve) => setTimeout(resolve, wait))
		const { done, details } = await refreshItemDetails(true)

		// An order without this item gets one look, for a collectible bought from a reseller's listing.
		if (done || !details || !orderHasItem(ids, details)) {
			return
		}
	}
}

// Keeps the setters of the item app's details and owned copies, in the order its code makes them.
const watchItemApp = () => {
	reactHook.hijackConstructor<ItemAppProps>(
		(props) =>
			"targetId" in props && "isBundle" in props && "permissions" in props && "translate" in props,
		(target, thisArg, args) => {
			// Swapped for one render only, so its setters can be told apart by order.
			const React: { useState: unknown } = reactHook.react
			const props = args[0]
			const calls: Array<{ initial: unknown; pair: [unknown, Setter] }> = []
			const useState = React.useState

			if (!isFunction(useState)) {
				return target.apply(thisArg, args)
			}

			React.useState = function (this: unknown, ...useArgs: unknown[]) {
				const pair = useState.apply(this, useArgs)

				if (isStatePair(pair)) {
					calls.push({ initial: useArgs[0], pair })
				}

				return pair
			}

			try {
				return target.apply(thisArg, args)
			} finally {
				React.useState = useState

				const details = calls.find(({ pair: [value] }) => {
					const state = fields(value)
					return !!state && state["id"] === props.targetId && "owned" in state
				})
				const owned = calls.find(({ initial }) => Array.isArray(initial) && initial.length === 0)

				itemApp =
					details &&
					owned &&
					typeof props.targetId === "number" &&
					Number.isSafeInteger(props.targetId)
						? {
								targetId: props.targetId,
								isBundle: !!props.isBundle,
								setDetails: details.pair[1],
								setOwned: owned.pair[1],
							}
						: itemApp?.targetId === props.targetId
							? itemApp
							: null
			}
		},
	)
}

const settle = (token: number, timedOut = false) => {
	const entry = waiting.get(token)

	if (!entry || (!timedOut && (entry.item === null || entry.content === null))) {
		return
	}

	waiting.delete(token)
	clearTimeout(entry.timer)

	if (entry.item || entry.content) {
		// The header refetches the balance on this, as after Roblox's own cart checkout.
		window.dispatchEvent(new CustomEvent("navigation-update-user-currency"))
	} else {
		entry.reload()
	}
}

const closeWithoutReload = (success: Success, reload: () => void) => {
	const token = nextToken++
	const entry: Waiting = {
		reload,
		item: null,
		content: null,
		timer: setTimeout(() => settle(token, true), ANSWER_TIMEOUT_MS),
	}

	waiting.set(token, entry)

	void refreshItemDetails()
		.then(({ done }) => done)
		.catch(() => false)
		.then((ok) => {
			entry.item = ok
			settle(token)
		})

	contentScript.send("purchaseClosed", token, success.kind, success.id, success.price)
}

const replaceReload = (props: DialogProps): DialogProps => {
	const reload = props.onDecline

	if (ours.has(reload)) {
		return props
	}

	let replacement = replacements.get(reload)

	if (!replacement) {
		const success = lastSuccess

		if (
			!success ||
			!isOn() ||
			Date.now() - success.at > SUCCESS_WINDOW_MS ||
			props.isPlace ||
			props.isPrivateServer ||
			props.expectedPrice !== success.price
		) {
			return props
		}

		// One success dialog per purchase. A later one for something else keeps its reload.
		lastSuccess = null
		replacement = () => closeWithoutReload(success, reload)
		ours.add(replacement)
		replacements.set(reload, replacement)
	}

	return { ...props, onDecline: replacement }
}

export const purchaseFunctions = {
	buyWithoutReload: () => {
		hijackXHR((request) => {
			if (isCartOrder(request.method, request.url)) {
				// Without one, the hook doesn't keep the body that lists what's bought.
				request.onRequest.push(() => {})
				request.onRead.push(() => {
					if (isOn()) {
						void refreshAfterOrder(orderIds(request.body)).catch(() => {})
					}
				})
				return
			}

			const target =
				String(request.method).toUpperCase() === "POST" ? purchaseTarget(request.url) : null

			if (!target) {
				return
			}

			// Without one, the hook doesn't keep the body that names the price.
			request.onRequest.push(() => {})

			request.onRead.push((json: unknown) => {
				const price = expectedPriceOf(request.body)

				lastSuccess =
					price !== null && isPurchaseSuccess(json) ? { ...target, price, at: Date.now() } : null
			})
		})

		watchItemApp()

		reactHook.hijackConstructor<DialogProps>(
			// The success dialog, whose close reloads the page.
			(props) =>
				typeof props.onDecline === "function" &&
				"transactionVerb" in props &&
				"shouldShowUnifiedPurchaseCompletionModal" in props,
			(target, thisArg, args) => {
				try {
					args[0] = replaceReload(args[0])
				} catch (ex) {
					console.error(ex)
				}

				return target.apply(thisArg, args)
			},
		)
	},
	purchaseApplied: (token: number, matched: boolean) => {
		const entry = waiting.get(Number(token))

		if (entry) {
			entry.content = matched === true
			settle(Number(token))
		}
	},
} satisfies InjectedTable
