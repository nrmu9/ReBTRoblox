import { test } from "node:test"
import assert from "node:assert/strict"
import { titleWithUsername, titleWithoutUsername } from "@/features/profile/titleName"

test("The username goes after the display name in Roblox's title", () => {
	assert.equal(
		titleWithUsername("Kreekcrafts - Roblox", "Kreekcrafts", "Pluto4xys"),
		"Kreekcrafts (@Pluto4xys) - Roblox",
	)
})

test("The title stays when both names are the same", () => {
	assert.equal(titleWithUsername("builderman - Roblox", "builderman", "builderman"), "builderman - Roblox")
})

test("A title that already has it, or doesn't start with the name, stays", () => {
	assert.equal(titleWithUsername("A (@b) - Roblox", "A", "b"), "A (@b) - Roblox")
	assert.equal(titleWithUsername("Roblox", "A", "b"), "Roblox")
	assert.equal(titleWithUsername("A - Roblox", "", "b"), "A - Roblox")
})

test("Turning it off gives Roblox's title back", () => {
	assert.equal(titleWithoutUsername("A (@b) - Roblox", "A", "b"), "A - Roblox")
	assert.equal(titleWithoutUsername("A - Roblox", "A", "b"), "A - Roblox")
})
