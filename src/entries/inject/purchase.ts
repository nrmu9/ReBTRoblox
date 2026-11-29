import type { InjectedTable } from "@/entries/inject/functions"
import { hijackXHR } from "@/entries/inject/hooks"
import { contentScript } from "@/entries/inject/messaging"
import { reactHook } from "@/entries/inject/react"
import { settings } from "@/entries/inject/state"
import {
	expectedPriceOf,
	isPurchaseSuccess,
	purchaseTarget,
	type PurchaseTarget,
} from "@/feat/robux/purchaseResult"

// Roblox opens its success dialog right after the purchase answers.
const SUCCESS_WINDOW_MS = 30e3
const ANSWER_TIMEOUT_MS = 5000
// As many owned copies as Roblox's item page asks for.
const OWNED_LIMIT = 500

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

const getJson = (url: string): Promise<any> =>
	fetch(url, { credentials: "include" })
		.then((res) => (res.ok ? res.json() : null))
		.catch(() => null)

const signedInUserId = () =>
	Number(document.querySelector<HTMLElement>(`meta[name="user-data"]`)?.dataset.userid) || 0

// Fetches what the item page's app fetched on load, now that the item is owned, and gives it to the app.
const refreshItemDetails = async (): Promise<boolean> => {
	const app = itemApp
	const userId = signedInUserId()
	const onItsPage = new RegExp(
		`^/(?:[a-z]{2}(?:-[a-z]{2,3})?/)?(?:catalog|bundles)/${app?.targetId}(?:/|$)`,
		"i",
	)

	if (!app || !userId || !onItsPage.test(location.pathname)) {
		return false
	}

	const type = app.isBundle ? "Bundle" : "Asset"
	const details = await getJson(
		`https://catalog.roblox.com/v1/catalog/items/${app.targetId}/details?itemType=${type}`,
	)

	if (details?.id !== app.targetId) {
		return false
	}

	let owned: unknown

	if (typeof details.collectibleItemId === "string") {
		const json = await getJson(
			`https://apis.roblox.com/marketplace-sales/v1/item/${encodeURIComponent(details.collectibleItemId)}/resellable-instances?cursor=&ownerType=User&ownerId=${userId}&limit=${OWNED_LIMIT}`,
		)
		owned = Array.isArray(json?.itemInstances)
			? json.itemInstances.map((instance: unknown) => ({ collectibleItemInstance: instance }))
			: null
	} else {
		const json = await getJson(
			`https://inventory.roblox.com/v1/users/${userId}/items/${type}/${app.targetId}`,
		)
		owned = json?.data
	}

	if (!Array.isArray(owned) || itemApp !== app) {
		return false
	}

	app.setDetails(details)
	app.setOwned(owned)
	return true
}

// Keeps the setters of the item app's details and owned copies, in the order its code makes them.
const watchItemApp = () => {
	reactHook.hijackConstructor(
		(props: any) =>
			"targetId" in props && "isBundle" in props && "permissions" in props && "translate" in props,
		(target: any, thisArg: any, args: any[]) => {
			const React = reactHook.React
			const props = args[0]
			const calls: Array<{ initial: unknown; pair: [unknown, Setter] }> = []
			const useState = React.useState

			React.useState = function (this: unknown, ...useArgs: unknown[]) {
				const pair = useState.apply(this, useArgs)
				calls.push({ initial: useArgs[0], pair })
				return pair
			}

			try {
				return target.apply(thisArg, args)
			} finally {
				React.useState = useState

				const details = calls.find(
					({ pair: [value] }: any) => value?.id === props.targetId && "owned" in value,
				)
				const owned = calls.find(({ initial }) => Array.isArray(initial) && initial.length === 0)

				itemApp =
					details && owned && Number.isSafeInteger(props.targetId)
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
		.catch(() => false)
		.then((ok) => {
			entry.item = ok
			settle(token)
		})

	contentScript.send("purchaseClosed", token, success.kind, success.id, success.price)
}

const replaceReload = (props: any): any => {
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

		// One success dialog per purchase; a later one for something else keeps its reload.
		lastSuccess = null
		replacement = () => closeWithoutReload(success, reload)
		ours.add(replacement)
		replacements.set(reload, replacement)
	}

	return { ...props, onDecline: replacement }
}

export const purchaseFunctions = {
	buyWithoutReload: () => {
		hijackXHR((request: any) => {
			const target =
				String(request.method).toUpperCase() === "POST" ? purchaseTarget(request.url) : null

			if (!target) {
				return
			}

			// Without one, the hook doesn't keep the body that names the price.
			request.onRequest.push(() => {})

			request.onResponse.push((json: unknown) => {
				const price = expectedPriceOf(request.body)

				lastSuccess =
					price !== null && isPurchaseSuccess(json) ? { ...target, price, at: Date.now() } : null
			})
		})

		watchItemApp()

		reactHook.hijackConstructor(
			// The success dialog, whose close reloads the page.
			(props: any) =>
				typeof props.onDecline === "function" &&
				"transactionVerb" in props &&
				"shouldShowUnifiedPurchaseCompletionModal" in props,
			(target: any, thisArg: any, args: any[]) => {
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
