import { test } from "node:test"
import assert from "node:assert/strict"
import { onFriendsPageTab } from "@/features/profile/viewer"

test("the friends tab is known with and without a hash, a path or a query", () => {
	for (const hash of ["", "#!/friends", "#!/friends/", "#!/friends?rayward=unsafe"]) {
		assert.equal(onFriendsPageTab("friends", hash), true, hash)
		assert.equal(onFriendsPageTab("following", hash), false, hash)
	}
})

test("other tabs aren't the friends tab", () => {
	for (const hash of [
		"#!/friend-requests",
		"#!/followers",
		"#!/following",
		"#!/mutuals",
		"#!/friendsother",
	]) {
		assert.equal(onFriendsPageTab("friends", hash), false, hash)
	}

	assert.equal(onFriendsPageTab("following", "#!/following"), true)
	assert.equal(onFriendsPageTab("following", "#!/followers"), false)
})
