import { test } from "node:test"
import assert from "node:assert/strict"
import {
	expectedPriceOf,
	isPurchaseSuccess,
	purchaseTarget,
	waitForCopies,
} from "@/features/robux/purchaseResult"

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
