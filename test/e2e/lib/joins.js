"use strict"

/**
 * Fakes gamejoin's server lookups for one place. The background's lookups belong to no test and take any
 * running test's fake, so an unscoped one would also answer the servers of other tests.
 */
const fakeJoins = (t, placeId, answer) =>
	t.fake(
		"https://gamejoin.roblox.com/v1/join-game-instance",
		({ body }) => {
			let asked = null

			try {
				asked = JSON.parse(body ?? "null")
			} catch {}

			if (asked?.placeId !== placeId) {
				return null
			}

			const json = typeof answer === "function" ? answer(asked) : answer
			return json ? { json } : null
		},
		{ method: "POST" },
	)

module.exports = { fakeJoins }
