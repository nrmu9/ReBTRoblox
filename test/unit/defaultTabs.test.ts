import { test } from "node:test"
import assert from "node:assert/strict"
import { defaultTabHash, namesTab, tabPageOf } from "@/features/site/defaultTabs"

const own = tabPageOf("/users/friends")!
const someone = tabPageOf("/users/156/friends")!

test("Inventory, friends and messages pages are found, with or without a user and a locale", () => {
	assert.deepEqual(tabPageOf("/users/inventory"), { page: "inventory", userId: null })
	assert.deepEqual(tabPageOf("/users/156/inventory"), { page: "inventory", userId: 156 })
	assert.deepEqual(tabPageOf("/de/users/156/inventory/"), { page: "inventory", userId: 156 })
	assert.deepEqual(tabPageOf("/users/156/friends"), { page: "friends", userId: 156 })
	assert.deepEqual(tabPageOf("/my/messages/"), { page: "messages", userId: null })
	assert.equal(tabPageOf("/users/156/profile"), null)
	assert.equal(tabPageOf("/my/messages/compose"), null)
})

test("An empty hash names no tab", () => {
	for (const hash of ["", "#", "#!", "#!/"]) {
		assert.equal(namesTab(hash), false, hash)
	}
	assert.equal(namesTab("#!/inbox"), true)
	assert.equal(namesTab("#!/accessories/head"), true)
})

test("The chosen tab goes in the hash when the link names none", () => {
	const inventory = tabPageOf("/users/inventory")!
	assert.equal(defaultTabHash(inventory, "", "classic-clothing", null), "#!/classic-clothing")
	assert.equal(defaultTabHash(inventory, "#!/", "badges", null), "#!/badges")
	assert.equal(defaultTabHash(tabPageOf("/my/messages")!, "", "sent", null), "#!/sent")
	assert.equal(defaultTabHash(someone, "", "followers", null), "#!/followers")
})

test("A link that names a tab wins", () => {
	assert.equal(defaultTabHash(tabPageOf("/my/messages")!, "#!/inbox", "news", null), null)
	assert.equal(defaultTabHash(someone, "#!/following", "followers", null), null)
})

test("Roblox's default, an unknown value or one from another page changes nothing", () => {
	const inventory = tabPageOf("/users/inventory")!
	assert.equal(defaultTabHash(inventory, "", "none", null), null)
	assert.equal(defaultTabHash(inventory, "", undefined, null), null)
	assert.equal(defaultTabHash(inventory, "", "followers", null), null)
	assert.equal(defaultTabHash(own, "", "accessories", null), null)
})

test("Requests only opens on your own friends page", () => {
	assert.equal(defaultTabHash(own, "", "friend-requests", null), "#!/friend-requests")
	assert.equal(defaultTabHash(someone, "", "friend-requests", true), "#!/friend-requests")
	assert.equal(defaultTabHash(someone, "", "friend-requests", false), null)
	assert.equal(defaultTabHash(someone, "", "friend-requests", null), null)
})
