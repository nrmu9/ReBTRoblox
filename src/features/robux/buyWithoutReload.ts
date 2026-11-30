import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { html } from "@/dom/html"
import { findAll } from "@/dom/query"
import { injectScript } from "@/platform/messaging"
import { isId, isKey, isOneOf } from "@/platform/pageInput"
import { getBalance, onBalance } from "@/features/robux/balance"
import { PURCHASE_KINDS } from "@/features/robux/purchaseResult"

// The header refetches the balance once the page world asks it to.
const BALANCE_WAIT_MS = 6000

// Roblox's own markup for an owned pass, as its pages render it after a reload.
const markStoreCards = (productId: string): boolean => {
	let matched = false

	for (const button of findAll(
		document,
		`.store-card-footer .PurchaseButton[data-product-id="${productId}"]`,
	)) {
		button.parentElement?.replaceChildren(html`<h5>Owned</h5>`)
		matched = true
	}

	return matched
}

const markPassPage = (productId: string, userId: number): boolean => {
	const page = document.querySelector(`#item-container[data-product-id="${productId}"]`)

	if (!page || page.getAttribute("data-asset-type") !== "Game Pass") {
		return false
	}

	const byline = page.querySelector(".item-name-container > div")
	const priceText = page.querySelector(".price-container-text")
	const action = page.querySelector(".action-button")

	if (!byline || !priceText || !action) {
		return false
	}

	if (!byline.querySelector(".label-checkmark")) {
		// The spaces between are part of Roblox's spacing.
		byline.append(
			html`<div class="divider">&nbsp;</div>`,
			" ",
			html`<div class="label-checkmark"><span class="icon-checkmark-white-bold"></span></div>`,
			" ",
			html`<span>Item Owned</span>`,
			" ",
		)
	}

	if (!priceText.querySelector(".item-first-line")) {
		priceText.prepend(html`<div class="item-first-line">This item is available in your inventory.</div>`)
	}

	action.replaceChildren(
		html`<a
			id="inventory-button"
			href="https://www.roblox.com/users/${userId}/inventory"
			class="btn-fixed-width-lg btn-control-md"
			data-button-action="inventory"
			>Inventory</a
		>`,
	)

	// Roblox's menu handles this button through delegation, so it works once added.
	const menu = page.querySelector("#item-context-menu .dropdown-menu")

	if (menu && !menu.querySelector("#delete-item")) {
		menu.prepend(html`<li><button role="button" id="delete-item">Delete from Inventory</button></li>`)
	}

	return true
}

// Later purchase dialogs read the balance from here, not from the header.
const syncDialogBalance = (userId: number, price: number) => {
	const data = document.getElementById("ItemPurchaseAjaxData")
	const before = Number(data?.getAttribute("data-user-balance-robux"))

	if (!data) {
		return
	}

	const set = (robux: number) => data.setAttribute("data-user-balance-robux", String(robux))

	// Makes sure the header's refetch is heard; what was known before isn't news.
	void getBalance(userId)

	const timer = setTimeout(() => {
		stop()

		if (Number.isSafeInteger(before)) {
			set(Math.max(0, before - price))
		}
	}, BALANCE_WAIT_MS)

	const stop = onBalance((robux) => {
		clearTimeout(timer)
		stop()
		set(robux)
	})
}

export const initBuyWithoutReload = (userId: number): void => {
	injectScript.listen("purchaseClosed", (token, kind, id, price) => {
		if (!isId(token) || !isOneOf(kind, PURCHASE_KINDS) || !isKey(id, 64)) {
			return
		}

		if (!Number.isSafeInteger(price) || (price as number) < 0) {
			return
		}

		// Collectibles are catalog items, whose page the page world refreshes itself.
		let matched = false

		if (kind === "product" && /^\d+$/.test(id)) {
			const onCards = markStoreCards(id)
			const onPage = markPassPage(id, userId)
			matched = onCards || onPage
		}

		syncDialogBalance(userId, price as number)
		injectScript.call("purchaseApplied", token, matched)
	})
}

export const buyWithoutReloadFeature = defineFeature({
	id: "buyWithoutReload",
	settings: "catalog.buyWithoutReload",
	pages: "www",
	live: false,
	async run() {
		const userId = await loggedInUserPromise

		if (userId > 0) {
			initBuyWithoutReload(userId)
		}
	},
})
