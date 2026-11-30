import { test } from "node:test"
import assert from "node:assert/strict"
import { lockReason, readPrivacy, saveError, valueLabel } from "@/features/privacy/options"

const option = (value: string, requirement?: string) =>
	requirement ? { option: { optionValue: value }, requirement } : { option: { optionValue: value } }

test("each setting reads its value, and the values Roblox offers in its order", () => {
	const states = readPrivacy({
		whoCanSeeMyOnlineStatus: {
			currentValue: "AllUsers",
			options: [
				option("AllUsers"),
				option("Friends", "SelfUpdateSetting"),
				option("NoOne", "SelfUpdateSetting"),
			],
		},
		privateServerPrivacy: {
			currentValue: "Friends",
			options: [
				option("AllUsers", "SelfUpdateSetting"),
				option("Friends"),
				option("Default", "SelfUpdateSetting"),
			],
		},
	})

	assert.deepEqual(
		states.map((state) => [state.key, state.value, state.locked]),
		[
			["whoCanSeeMyOnlineStatus", "AllUsers", null],
			["privateServerPrivacy", "Friends", null],
		],
	)
	assert.deepEqual(
		states[0]?.choices.map((choice) => choice.label),
		["Everyone", "Friends", "No one"],
	)
	// A value without a known meaning is left out.
	assert.deepEqual(
		states[1]?.choices.map((choice) => choice.value),
		["AllUsers", "Friends"],
	)
})

test("values Roblox wants more for are locked with the reason", () => {
	const [join] = readPrivacy({
		whoCanJoinMeInExperiences: {
			currentValue: "Friends",
			options: [
				option("All", "Inherited"),
				option("Friends"),
				option("NoOne", "SelfUpdateSetting"),
				option("TrustedFriends", "ParentalConsent"),
			],
		},
	})

	assert.equal(join?.locked, null)
	assert.deepEqual(
		join?.choices.map((choice) => [choice.value, choice.locked]),
		[
			["All", "Limited by your online status"],
			["Friends", null],
			["TrustedFriends", "Needs a parent's permission"],
			["NoOne", null],
		],
	)
})

test("a setting with nothing else to pick is locked as a whole", () => {
	const [online, inventory] = readPrivacy({
		whoCanSeeMyInventory: { currentValue: "Friends", options: [] },
		whoCanSeeMyOnlineStatus: {
			currentValue: "NoOne",
			options: [option("NoOne"), option("AllUsers", "FacialAgeEstimation")],
		},
	})

	assert.equal(inventory?.locked, "Can't be changed on your account")
	assert.equal(online?.locked, "Needs an age check")
})

test("missing or broken settings are skipped", () => {
	assert.deepEqual(readPrivacy(null), [])
	assert.deepEqual(readPrivacy({ whoCanSeeMyInventory: { options: [] } }), [])
})

test("requirements that a click covers don't lock", () => {
	assert.equal(lockReason(undefined), null)
	assert.equal(lockReason("SelfUpdateSetting"), null)
	assert.equal(lockReason("None"), null)
	assert.equal(lockReason("Inherited", "whoCanSeeMyInventory"), "Limited by another privacy setting")
	assert.equal(lockReason("SomethingNew"), "Can't be changed on your account")
})

test("labels fall back to the value split into words", () => {
	assert.equal(valueLabel("whoCanJoinMeInExperiences", "Following"), "Friends & people I follow")
	assert.equal(valueLabel("privateServerPrivacy", "SomeNewValue"), "Some New Value")
})

test("save errors say why", () => {
	assert.equal(saveError(400, { errors: [{ message: "Nope" }] }), "Nope")
	assert.equal(
		saveError(403, { errors: [{ message: "Challenge is required" }] }),
		"Roblox wants you to confirm this in its Privacy settings",
	)
	assert.equal(saveError(429, null), "Too many changes, try again in a moment")
	assert.equal(saveError(0, null), "Couldn't reach Roblox")
})
