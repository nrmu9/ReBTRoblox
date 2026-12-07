import { test } from "node:test"
import assert from "node:assert/strict"
import { createProps, menuItems, planMenu, readMenuId } from "@/features/site/contextMenuPlan"

const items = menuItems()

test("link patterns also match language-prefixed paths, and every item has a page twin", () => {
	const user = items.find((item) => item.id === "userLink")
	assert.deepEqual(user?.targetUrlPatterns, ["*://*.roblox.com/users/*/*", "*://*.roblox.com/*/users/*/*"])

	const userPage = items.find((item) => item.id === "userLink_page")
	assert.deepEqual(userPage?.contexts, ["page"])
	assert.deepEqual(userPage?.documentUrlPatterns, user?.targetUrlPatterns)
	assert.equal(userPage?.targetUrlPatterns, undefined)
	assert.equal(items.length, 30)
})

test("with nothing hovered, the default items show and the parents don't", () => {
	const plan = planMenu(items, true, null, false)

	assert.equal(plan.visible["userLink"], true)
	assert.equal(plan.visible["copyParent"], false)
	assert.equal(plan.visible["instanceId"], false)
	assert.deepEqual(plan.custom, [])
})

test("the setting off hides everything", () => {
	const plan = planMenu(items, false, { types: ["page"], items: { instanceId_page: "abc" } }, false)

	assert.ok(Object.values(plan.visible).every((shown) => !shown))
	assert.deepEqual(plan.custom, [])
})

test("a page's values replace the items of its kind and nest under their parent", () => {
	const plan = planMenu(
		items,
		true,
		{
			types: ["page"],
			items: { copyParent_page: true, placeLink_page: "123", universeLink_page: "456" },
		},
		false,
	)

	assert.equal(plan.visible["copyParent_page"], true)
	assert.equal(plan.visible["placeLink_page"], false)
	assert.equal(plan.visible["userLink_page"], false)
	// Links are another kind, so they keep their own items.
	assert.equal(plan.visible["userLink"], true)

	assert.deepEqual(
		plan.custom.map((props) => [props.id, props.parentId]),
		[
			['custom!placeLink_page!"123"', "copyParent_page"],
			['custom!universeLink_page!"456"', "copyParent_page"],
		],
	)
	assert.deepEqual(readMenuId(plan.custom[0]!.id), { id: "placeLink_page", data: "123" })
})

test("a value without its parent stays at the top level", () => {
	const plan = planMenu(items, true, { types: ["page"], items: { instanceId_page: "abc" } }, false)

	assert.deepEqual(plan.custom, [
		{
			id: 'custom!instanceId_page!"abc"',
			title: "Copy server ID",
			contexts: ["page"],
			documentUrlPatterns: ["*://*.roblox.com/*", "*://*.rbxcdn.com/*"],
		},
	])
})

test("link items work on any site only when the background can copy by itself", () => {
	const instance = items.find((item) => item.id === "instanceId")!
	assert.equal(createProps(instance, true).documentUrlPatterns, undefined)
	assert.deepEqual(createProps(instance, false).documentUrlPatterns, [
		"*://*.roblox.com/*",
		"*://*.rbxcdn.com/*",
	])
	assert.deepEqual(readMenuId("userLink"), { id: "userLink", data: null })
})
