import { test } from "node:test"
import assert from "node:assert/strict"
import { expectedPriceOf, isPurchaseSuccess, purchaseTarget } from "@/features/robux/purchaseResult"

const COLLECTIBLE = "b08cdd96-25a5-4b00-be4b-ead9133e1bf2"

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
