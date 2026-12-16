import { test } from "node:test"
import assert from "node:assert/strict"
import { ApiError } from "@/api/request"
import { isPassing, PassingError } from "@/util/passing"

const status = (code: number) => new ApiError("status", "https://games.roblox.com/", null, code)

test("a busy Roblox, a lost connection and a page left early pass by themselves", () => {
	for (const error of [
		status(429),
		status(503),
		status(401),
		new ApiError("network", "", null),
		new ApiError("timeout", "", null),
		new ApiError("aborted", "", null),
		new TypeError("Failed to fetch"),
		new TypeError("NetworkError when attempting to fetch resource."),
		new DOMException("gone", "AbortError"),
		new PassingError("busy"),
	]) {
		assert.equal(isPassing(error), true, String(error))
	}
})

test("a refused or unreadable answer and our own mistakes are still errors", () => {
	for (const error of [
		status(400),
		status(403),
		status(404),
		new ApiError("invalid", "", null, 200),
		new TypeError("x is undefined"),
		"Failed to fetch",
		null,
	]) {
		assert.equal(isPassing(error), false, String(error))
	}
})
