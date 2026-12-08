import { test } from "node:test"
import assert from "node:assert/strict"
import { endpointOf, loadEndpoints } from "@/api"
import {
	hasSales,
	isSaleFilter,
	matchesSaleFilter,
	parsePasses,
	parseShopCategories,
	parseShopOffers,
	productDiscounts,
} from "@/features/game/sales"

await loadEndpoints()

const readProducts = (list: unknown[]) =>
	endpointOf("store.devProducts").parse({ developerProducts: list })?.items ?? null

const readPasses = (list: unknown[]) => endpointOf("store.passes").parse({ gamePasses: list })?.items ?? null

const productDiscount = (json: object) =>
	productDiscounts(readProducts([{ ProductId: 1, ...json }])).get(1) ?? null

const passDiscount = (json: object) => parsePasses(readPasses([{ id: 1, ...json }]))[0]?.discount ?? null

test("a developer product's discount uses Roblox's percent and base price", () => {
	assert.deepEqual(
		productDiscount({
			PriceInRobux: 29,
			UserBasePriceInRobux: 49,
			PriceDiscountDetails: [
				{ AmountInRobux: 20, Percent: 40, Type: "Sale", localizedDiscountAttribution: "Winter sale" },
			],
		}),
		{ price: 29, original: 49, percent: 40, label: "Winter sale", kind: "sale" },
	)
})

test("a game pass's discount adds up its parts when the base price is missing", () => {
	assert.deepEqual(
		passDiscount({
			price: 70,
			priceDiscountDetails: [{ amountInRobux: 20 }, { amountInRobux: 10 }],
		}),
		{ price: 70, original: 100, percent: 30, label: "", kind: "sale" },
	)
})

test("a Roblox Plus discount alone is the buyer's perk, not a sale", () => {
	const plus = passDiscount({
		price: 267,
		userBasePriceInRobux: 333,
		priceDiscountDetails: [
			{ Type: "RobloxPlusSubscription", AmountInRobux: 66, Percent: 20, EndTime: null },
		],
	})
	const both = passDiscount({
		price: 200,
		userBasePriceInRobux: 333,
		priceDiscountDetails: [
			{ Type: "RobloxPlusSubscription", AmountInRobux: 66, Percent: 20 },
			{ Type: "Sale", AmountInRobux: 67, Percent: 20 },
		],
	})

	assert.equal(plus?.kind, "plus")
	assert.equal(plus?.percent, 20)
	assert.equal(both?.kind, "sale")
	assert.equal(both?.percent, 40)

	const discounts = new Map([
		[1, plus!],
		[2, both!],
	])
	const item = (id: number) => ({ id, price: 1, forSale: true })
	assert.equal(matchesSaleFilter(item(1), "discounted", discounts), false)
	assert.equal(matchesSaleFilter(item(2), "discounted", discounts), true)
	assert.equal(hasSales(new Map([[1, plus!]])), false)
})

test("no discount without details, or when nothing is taken off", () => {
	assert.equal(passDiscount({ price: 333, userBasePriceInRobux: 333, priceDiscountDetails: [] }), null)
	assert.equal(productDiscount({ PriceInRobux: 50, PriceDiscountDetails: [{ AmountInRobux: 0 }] }), null)
	assert.equal(passDiscount({ price: null, priceDiscountDetails: [{ amountInRobux: 5 }] }), null)
	assert.equal(passDiscount({}), null)
})

test("discounts are keyed by the id the cards link to", () => {
	const found = productDiscounts(
		readProducts([
			{
				ProductId: 1,
				PriceInRobux: 80,
				UserBasePriceInRobux: 100,
				PriceDiscountDetails: [{ AmountInRobux: 20 }],
			},
			{ ProductId: 2, PriceInRobux: 80, PriceDiscountDetails: [] },
			{ PriceInRobux: 1, PriceDiscountDetails: [{ AmountInRobux: 1 }] },
		]),
	)

	assert.deepEqual([...found.keys()], [1])
	assert.equal(productDiscounts(null).size, 0)
})

test("passes keep off-sale ones, which Roblox's store leaves out", () => {
	const passes = parsePasses(
		readPasses([
			{ id: 5, displayName: "VIP", isForSale: true, price: 100, displayIconImageAssetId: 9 },
			{ id: 6, name: "Old pass", isForSale: false, price: null },
			{ id: 0, name: "Broken" },
		]),
	)

	assert.deepEqual(
		passes.map((pass) => [pass.id, pass.name, pass.forSale, pass.iconId]),
		[
			[5, "VIP", true, 9],
			[6, "Old pass", false, 0],
		],
	)
})

test("shop categories keep the game's products and passes, not Robux packs", () => {
	const categories = parseShopCategories(
		endpointOf("store.shopWidgets").parse({
			categories: [
				{
					name: "Top picks",
					items: [
						{ id: 1, type: "Product" },
						{ id: 2, type: "GamePass" },
					],
				},
				{ name: "Robux", items: [{ id: 3242, type: "Robux" }] },
				{ name: "", items: [{ id: 4, type: "Product" }] },
			],
		}),
	)

	assert.equal(categories.length, 1)
	assert.equal(categories[0]!.name, "Top picks")
	assert.deepEqual([...categories[0]!.productIds], [1])
	assert.deepEqual([...categories[0]!.passIds], [2])
	assert.deepEqual(parseShopCategories(null), [])
	assert.deepEqual(parseShopCategories(endpointOf("store.shopWidgets").parse({})), [])
})

test("shop offers that are available and not yet over", () => {
	const now = Date.parse("2026-11-29T00:00:00Z")
	const banner = (title: string) => [{ type: "BANNER", banner: { title, modal: { body: "More Robux" } } }]

	const offers = parseShopOffers(
		endpointOf("store.shopOffers").parse({
			offers: [
				{
					offerStatus: "AVAILABLE",
					expirationTimeInUTC: "2026-12-01T00:00:00Z",
					presentationData: banner("Bonus"),
				},
				{
					offerStatus: "AVAILABLE",
					expirationTimeInUTC: "2026-11-01T00:00:00Z",
					presentationData: banner("Over"),
				},
				{ offerStatus: "CLAIMED", presentationData: banner("Used") },
				{
					offerStatus: "AVAILABLE",
					presentationData: [{ type: "MENU_BADGE", menuBadge: { title: "Badge only" } }],
				},
			],
		}),
		now,
	)

	assert.deepEqual(offers, [
		{ title: "Bonus", body: "More Robux", expires: Date.parse("2026-12-01T00:00:00Z") },
		{ title: "Badge only", body: "", expires: null },
	])
})

test("sale filters", () => {
	const discounts = new Map([
		[1, { price: 5, original: 10, percent: 50, label: "", kind: "sale" as const }],
	])
	const shop = new Map([["shop:0", new Set([2])]])
	const onSale = { id: 1, price: 5, forSale: true }
	const full = { id: 2, price: 10, forSale: true }
	const off = { id: 3, price: null, forSale: true }

	assert.deepEqual(
		[onSale, full, off].map((item) => [
			matchesSaleFilter(item, "all", discounts),
			matchesSaleFilter(item, "forSale", discounts),
			matchesSaleFilter(item, "offSale", discounts),
			matchesSaleFilter(item, "discounted", discounts),
			matchesSaleFilter(item, "shop:0", discounts, shop),
		]),
		[
			[true, true, false, true, false],
			[true, true, false, false, true],
			[true, false, true, false, false],
		],
	)
})

test("shop categories are valid filters", () => {
	assert.equal(isSaleFilter("shop:0"), true)
	assert.equal(isSaleFilter("shop:12"), true)
	assert.equal(isSaleFilter("shop:"), false)
	assert.equal(isSaleFilter("discounted"), true)
	assert.equal(isSaleFilter("toString"), false)
})
