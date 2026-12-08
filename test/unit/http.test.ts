import { test } from "node:test"
import assert from "node:assert/strict"
import {
	HttpStatus,
	isClientError,
	isRateLimited,
	isServerError,
	isSuccess,
	parseRetryAfter,
} from "@/api/http"

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0)

test("Retry-After is seconds or an HTTP date, in ms from now", () => {
	assert.equal(parseRetryAfter("5", NOW), 5000)
	assert.equal(parseRetryAfter(2.5, NOW), 2500)
	assert.equal(parseRetryAfter("Tue, 08 Dec 2026 12:00:30 GMT", NOW), 30_000)
	assert.equal(
		parseRetryAfter("Tue, 08 Dec 2026 11:59:00 GMT", NOW),
		-60_000,
		"a date gone by is for the caller to clamp",
	)
})

test("a missing or unreadable Retry-After is null", () => {
	assert.equal(parseRetryAfter(null, NOW), null)
	assert.equal(parseRetryAfter(undefined, NOW), null)
	assert.equal(parseRetryAfter("soon", NOW), null)
	assert.equal(parseRetryAfter({ seconds: 5 }, NOW), null)
})

test("status groups", () => {
	assert.ok(isRateLimited(HttpStatus.TooManyRequests))
	assert.ok(!isRateLimited(HttpStatus.Forbidden))
	assert.ok(!isRateLimited(undefined))
	assert.ok(isSuccess(204))
	assert.ok(!isSuccess(301))
	assert.ok(isClientError(HttpStatus.NotFound))
	assert.ok(!isClientError(HttpStatus.InternalServerError))
	assert.ok(isServerError(HttpStatus.GatewayTimeout))
	assert.ok(!isServerError(HttpStatus.TooManyRequests))
})
