// @ts-check
"use strict"

/**
 * @import { Context } from "./context"
 * @import { FakeCall } from "./types"
 */

/**
 * What a test is told: the request gamejoin was sent.
 * @typedef {{ placeId?: unknown, gameId?: unknown }} JoinAsked
 */

/**
 * Fakes gamejoin's server lookups for one place. The background's lookups belong to no test and take any
 * running test's fake, so an unscoped one would also answer the servers of other tests.
 * @param {Context} t
 * @param {number} placeId
 * @param {object | ((asked: JoinAsked) => object | null)} answer gamejoin's JSON, or a function of the request that makes it.
 * @returns {FakeCall[]}
 */
const fakeJoins = (t, placeId, answer) =>
	t.fake(
		"https://gamejoin.roblox.com/v1/join-game-instance",
		({ body }) => {
			/** @type {JoinAsked | null} */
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
