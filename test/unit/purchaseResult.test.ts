import { test } from "node:test"
import assert from "node:assert/strict"
import {
	expectedPriceOf,
	isCartOrder,
	isPurchaseSuccess,
	orderHasItem,
	orderIds,
	purchaseTarget,
	standInCopies,
	waitForCopies,
} from "@/features/robux/purchaseResult"

const COLLECTIBLE = "b08cdd96-25a5-4b00-be4b-ead9133e1bf2"

// As the shopping cart sends it: a classic item by product id, a collectible by its product id.
const ORDER = JSON.stringify({
	purchasingUser: "users/1",
	context: { productSurface: "CATALOG" },
	fulfillmentGroups: [
		{
			strategy: "BEST_EFFORT",
			lineItems: [
				{ virtualEconomyProductId: "11589862", agreedPriceRobux: 50 },
				{ collectibleProductId: "D7A9C0E2-1111-4222-8333-944455556666", agreedPriceRobux: 80 },
			],
		},
	],
})

test("isCartOrder knows the cart's checkout and nothing else", () => {
	assert.ok(
		isCartOrder(
			"POST",
			"https://apis.roblox.com/cloud/v2/avatar-marketplace-orders?idempotencyKey.key=abc",
		),
	)
	assert.ok(isCartOrder("post", "https://apis.roblox.com/cloud/v2/avatar-marketplace-orders"))
	assert.ok(!isCartOrder("GET", "https://apis.roblox.com/cloud/v2/avatar-marketplace-orders"))
	assert.ok(!isCartOrder("POST", "https://apis.roblox.com/cloud/v2/avatar-marketplace-orders-x"))
	assert.ok(!isCartOrder("POST", "https://evil.example/cloud/v2/avatar-marketplace-orders"))
})

test("orderIds reads every line item's ids, lowercased", () => {
	const ids = orderIds(ORDER)
	assert.ok(ids.has("11589862"))
	assert.ok(ids.has("d7a9c0e2-1111-4222-8333-944455556666"))
	assert.equal(orderIds("not json").size, 0)
	assert.equal(orderIds({ fulfillmentGroups: "nope" }).size, 0)
	assert.equal(orderIds(null).size, 0)
})

test("orderHasItem matches the page's item by product or collectible ids", () => {
	const ids = orderIds(ORDER)
	assert.ok(orderHasItem(ids, { id: 48474313, productId: 11589862 }))
	assert.ok(
		orderHasItem(ids, {
			collectibleItemId: COLLECTIBLE,
			collectibleProductId: "d7a9c0e2-1111-4222-8333-944455556666",
		}),
	)
	assert.ok(!orderHasItem(ids, { productId: 1 }))
	assert.ok(!orderHasItem(ids, { productId: 0, collectibleItemId: "" }))
	assert.ok(!orderHasItem(ids, {}))
})

test("purchaseTarget knows the endpoints Roblox's dialog buys through", () => {
	assert.deepEqual(purchaseTarget("https://apis.roblox.com/game-passes/v1/game-passes/82653421/purchase"), {
		kind: "product",
		id: "82653421",
	})
	assert.deepEqual(purchaseTarget("https://economy.roblox.com/v1/purchases/products/123"), {
		kind: "product",
		id: "123",
	})
	assert.deepEqual(
		purchaseTarget(
			`https://apis.roblox.com/marketplace-sales/v1/item/${COLLECTIBLE.toUpperCase()}/purchase-item`,
		),
		{ kind: "collectible", id: COLLECTIBLE },
	)
	assert.deepEqual(
		purchaseTarget(`https://apis.roblox.com/marketplace-sales/v1/item/${COLLECTIBLE}/purchase-resale`),
		{
			kind: "collectible",
			id: COLLECTIBLE,
		},
	)
})

test("purchaseTarget leaves everything else alone", () => {
	assert.equal(
		purchaseTarget("https://apis.roblox.com/developer-products/v1/developer-products/5/purchase"),
		null,
	)
	assert.equal(purchaseTarget("https://apis.roblox.com/v1/subscriptions/purchase-with-robux/x"), null)
	assert.equal(purchaseTarget("https://economy.roblox.com/v1/purchases/products/123?x=1"), null)
	assert.equal(purchaseTarget("https://evil.example/game-passes/v1/game-passes/1/purchase"), null)
	assert.equal(purchaseTarget(42), null)
})

test("isPurchaseSuccess accepts Roblox's success answers", () => {
	assert.equal(
		isPurchaseSuccess({ purchased: true, reason: "Success", statusCode: 200, transactionVerb: "bought" }),
		true,
	)
	assert.equal(
		isPurchaseSuccess({
			purchaseResult: "Purchase transaction success.",
			purchased: true,
			pending: false,
			errorMessage: null,
		}),
		true,
	)
})

test("isPurchaseSuccess refuses failures, delays and odd shapes", () => {
	assert.equal(isPurchaseSuccess({ purchased: false, reason: "InsufficientFunds" }), false)
	assert.equal(isPurchaseSuccess({ purchased: false, reason: "TwoStepVerificationRequired" }), false)
	assert.equal(isPurchaseSuccess({ purchased: true, statusCode: 500 }), false)
	assert.equal(isPurchaseSuccess({ purchased: true, pending: true }), false)
	assert.equal(
		isPurchaseSuccess({ purchased: true, failureReason: "x", expirationTimeInMinutes: 5 }),
		false,
	)
	assert.equal(
		isPurchaseSuccess({ purchased: true, FailureReason: "x", ExpirationTimeInMinutes: 5 }),
		false,
	)
	assert.equal(isPurchaseSuccess({ purchased: "true" }), false)
	assert.equal(isPurchaseSuccess(null), false)
	assert.equal(isPurchaseSuccess([{ purchased: true }]), false)
})

test("expectedPriceOf reads the price from the request body", () => {
	assert.equal(expectedPriceOf('{"expectedPrice":95,"idempotencyKey":"x"}'), 95)
	assert.equal(expectedPriceOf({ expectedPrice: 0 }), 0)
	assert.equal(expectedPriceOf('{"expectedPrice":-1}'), null)
	assert.equal(expectedPriceOf('{"expectedPrice":"95"}'), null)
	assert.equal(expectedPriceOf("not json"), null)
	assert.equal(expectedPriceOf(undefined), null)
})

/** Answers in turn, counting the asks and the waits between them. */
const inventory = (answers: Array<unknown[] | null | Error>) => {
	const waits: number[] = []
	let asked = 0

	return {
		waits,
		get asked() {
			return asked
		},
		sleep: async (ms: number) => {
			waits.push(ms)
		},
		getCopies: async () => {
			const answer = answers[asked++] ?? []

			if (answer instanceof Error) {
				throw answer
			}

			return answer
		},
	}
}

test("waitForCopies asks again until the bought copy reaches the inventory", async () => {
	const copy = { id: 1 }
	const inv = inventory([[], null, new Error("network"), [copy]])

	assert.deepEqual(await waitForCopies(inv.getCopies, () => true, inv.sleep), [copy])
	assert.equal(inv.asked, 4)
	assert.deepEqual(inv.waits, [1000, 2000, 3000, 5000])
})

test("waitForCopies gives up after its last wait", async () => {
	const inv = inventory([])

	assert.equal(await waitForCopies(inv.getCopies, () => true, inv.sleep), null)
	assert.equal(inv.asked, 5)
})

test("waitForCopies stops once the page has moved on", async () => {
	let onPage = true
	const inv = inventory([[], [{ id: 1 }]])
	const sleep = async (ms: number) => {
		await inv.sleep(ms)
		onPage = inv.waits.length < 2
	}

	assert.equal(await waitForCopies(inv.getCopies, () => onPage, sleep), null)
	assert.equal(inv.asked, 1)
})

test("waitForCopies drops copies that arrive after the page moved on", async () => {
	let onPage = true
	const inv = inventory([])
	const getCopies = async () => {
		onPage = false
		return [{ id: 1 }]
	}

	assert.equal(await waitForCopies(getCopies, () => onPage, inv.sleep), null)
})

test("standInCopies counts a regular item owned before the inventory has it", () => {
	assert.deepEqual(
		standInCopies(
			{ id: 1191111625, name: "Beast Mode Bandana", owned: true, itemRestrictions: [] },
			"Asset",
		),
		[{ type: "Asset", id: 1191111625, name: "Beast Mode Bandana", instanceId: null }],
	)
	assert.equal(standInCopies({ id: 1, owned: false, itemRestrictions: [] }, "Asset"), null)
})

test("standInCopies shapes a regular item sold by collectible id as a collectible instance", () => {
	assert.deepEqual(
		standInCopies({ id: 1, owned: true, collectibleItemId: COLLECTIBLE, itemRestrictions: [] }, "Asset"),
		[
			{
				collectibleItemInstance: {
					collectibleItemId: COLLECTIBLE,
					collectibleInstanceId: null,
					serialNumber: null,
				},
			},
		],
	)
})

test("standInCopies leaves limiteds and collectibles to their real copies", () => {
	assert.equal(standInCopies({ id: 1, owned: true, itemRestrictions: ["Limited"] }, "Asset"), null)
	assert.equal(standInCopies({ id: 1, owned: true, itemRestrictions: ["LimitedUnique"] }, "Asset"), null)
	assert.equal(
		standInCopies(
			{ id: 1, owned: true, collectibleItemId: COLLECTIBLE, itemRestrictions: ["Collectible"] },
			"Bundle",
		),
		null,
	)
	assert.equal(standInCopies({ id: 1, owned: true }, "Asset"), null)
})
