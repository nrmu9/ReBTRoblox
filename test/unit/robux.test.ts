import { test } from "node:test"
import assert from "node:assert/strict"
import { formatRobux, parseRobux, pickPrice } from "@/features/robux/amounts"
import {
	allowance,
	hardAllowance,
	amountProblem,
	askParentsToSend,
	INITIATE_URL,
	limitsText,
	PARENT_REQUEST_URL,
	processUrl,
	sendRobuxTransfer,
	answerOf,
	pageAnswerOf,
	postAnswer,
	sentAmounts,
	stepEndpoint,
	transferStepOf,
	type Post,
	type PostAnswer,
	type TransferStep,
} from "@/features/robux/transfer"
import { list } from "@/api/check"
import { readTransactionRecord } from "@/api/endpoints/transactions"
import { readTransferLimits } from "@/api/endpoints/transfer"
import { csrfStore } from "@/api/csrf"
import { endpointRequest } from "@/api/endpoint"
import { createClient } from "@/api/request"
import { toUserId } from "@/api/ids"

/** A Post on a client of its own over a faked fetch, as the page's would send it. */
const clientPost = (fetchImpl: typeof fetch): Post => {
	const client = createClient({
		fetch: () => fetchImpl,
		csrf: csrfStore(() => "old-token"),
		blocked: () => Promise.resolve(false),
	})

	return (step, params) => {
		const endpoint = stepEndpoint(step)
		return postAnswer(
			client.request(endpointRequest(`transfer.${step}`, endpoint, params), endpoint.parse),
		)
	}
}

test("Robux amounts are read in any digit grouping", () => {
	assert.equal(parseRobux("20"), 20)
	assert.equal(parseRobux(" 1,234 "), 1234)
	assert.equal(parseRobux("1.234.567"), 1234567)
	assert.equal(parseRobux("1 234"), 1234)
	assert.equal(parseRobux("1.2K"), null)
	assert.equal(parseRobux("Free"), null)
	assert.equal(parseRobux("12,34"), null)
	assert.equal(parseRobux(""), null)
})

test("The price is the last amount that isn't crossed out", () => {
	assert.equal(pickPrice([{ robux: 20, struck: false }]), 20)
	assert.equal(
		pickPrice([
			{ robux: 100, struck: true },
			{ robux: 90, struck: false },
		]),
		90,
	)
	assert.equal(pickPrice([{ robux: 100, struck: true }]), null)
	assert.equal(pickPrice([]), null)
})

test("Amounts below zero keep their separators", () => {
	assert.equal(formatRobux(-1234), "-1,234")
	assert.equal(formatRobux(1234), "1,234")
	assert.equal(formatRobux(0), "0")
})

const ME = toUserId(10)
const DAY = 24 * 60 * 60e3
const NOW = Date.parse("2026-11-29T12:00:00Z")

const transfer = (id: string, role: string, amount: number, ago: number, sender: number = ME) => ({
	transactionType: "CurrencyTransfer",
	created: new Date(NOW - ago).toISOString(),
	details: { transferRequestId: id, transferRole: role, senderTargetId: String(sender) },
	currency: { amount, type: "Robux" },
})

test("Sent Robux are counted per day and month, refunds taken off", () => {
	const page = list(readTransactionRecord)([
		transfer("1", "Sender", -100, DAY / 2),
		transfer("2", "Sender", -50, 2 * DAY),
		transfer("3", "Sender", -40, 10 * DAY),
		transfer("3", "SenderRefund", 40, 9 * DAY),
		transfer("4", "Sender", -500, 31 * DAY),
		transfer("5", "Receiver", 100, DAY / 4, 99),
		transfer("6", "Sender", -30, DAY / 3, 99),
		{ broken: true },
	])
	const sent = sentAmounts(page ?? [], ME, NOW)

	assert.deepEqual(sent, { day: 100, month: 150 })
})

test("Limits come from Roblox's answer, and the smallest one wins", () => {
	const limits = readTransferLimits({
		perTransferLimit: 500,
		dailyLimit: 500,
		monthlyLimit: 1000,
		isParentBound: false,
	})!

	assert.deepEqual(limits, { perTransfer: 500, daily: 500, monthly: 1000, parentBound: false })
	assert.equal(readTransferLimits({ perTransferLimit: 500 }), null)
	assert.equal(readTransferLimits({ perTransferLimit: 5, dailyLimit: 5, monthlyLimit: 5.5 }), null)
	assert.equal(
		readTransferLimits({ perTransferLimit: 5, dailyLimit: 5, monthlyLimit: 5, isParentBound: true })
			?.parentBound,
		true,
	)

	assert.deepEqual(allowance(limits, { day: 0, month: 0 }, 40), { max: 40, reason: "balance" })
	assert.deepEqual(allowance(limits, { day: 450, month: 450 }, 9000), { max: 50, reason: "daily" })
	assert.deepEqual(allowance(limits, { day: 0, month: 900 }, 9000), { max: 100, reason: "monthly" })
	assert.deepEqual(allowance(limits, { day: 0, month: 0 }, 9000), { max: 500, reason: "perTransfer" })
	assert.deepEqual(allowance(limits, { day: 600, month: 0 }, 9000), { max: 0, reason: "daily" })
})

test("The limits line leads with what can be sent now", () => {
	const limits = { perTransfer: 5000, daily: 5000, monthly: 10000, parentBound: false }

	assert.equal(
		limitsText(allowance(limits, { day: 0, month: 9383 }, 20000), false),
		"You can send up to 617 Robux right now, what's left of your monthly limit by our count.",
	)
	assert.equal(
		limitsText(allowance(limits, { day: 0, month: 0 }, 20000), false),
		"You can send up to 5,000 Robux right now, the most for one transfer.",
	)
	assert.equal(
		limitsText(allowance(limits, { day: 4000, month: 4000 }, 20000), true),
		"You can send up to 1,000 Robux right now, what's left of your daily limit by our count. A parent has to approve each transfer.",
	)
	assert.equal(
		limitsText(allowance(limits, { day: 0, month: 0 }, 40), false),
		"You can send up to 40 Robux right now, all the Robux you have.",
	)
	assert.equal(
		limitsText(allowance(limits, { day: 5000, month: 5000 }, 20000), false),
		"By our count you've reached your daily limit for sending Robux.",
	)
	assert.equal(
		limitsText(allowance(limits, { day: 0, month: 0 }, 5), false),
		"You need at least 10 Robux to send any.",
	)
})

test("Only Roblox's own answers block a send; what was sent is only counted", () => {
	const limits = { perTransfer: 500, daily: 500, monthly: 1000, parentBound: false }

	assert.deepEqual(hardAllowance(limits, 9000), { max: 500, reason: "perTransfer" })
	assert.deepEqual(hardAllowance(limits, 40), { max: 40, reason: "balance" })
	assert.equal(amountProblem(300, hardAllowance(limits, 9000)), null, "even with 450 counted as sent today")
})

test("Amounts are checked before they can be sent", () => {
	const allowed = { max: 300, reason: "daily" } as const

	assert.equal(amountProblem(100, allowed), null)
	assert.equal(amountProblem(300, allowed), null)
	assert.ok(/at least 10 Robux/.test(amountProblem(5, allowed) ?? ""))
	assert.ok(/300 more Robux today/.test(amountProblem(301, allowed) ?? ""))
	assert.ok(/whole number/.test(amountProblem(null, allowed) ?? ""))
	assert.ok(/don't have that many/.test(amountProblem(50, { max: 40, reason: "balance" }) ?? ""))
})

test("The page side only posts to transfer addresses", () => {
	assert.equal(transferStepOf(INITIATE_URL), "initiate")
	assert.equal(transferStepOf(PARENT_REQUEST_URL), "askParents")
	assert.equal(transferStepOf(processUrl("RXT-123")), "process")
	assert.equal(transferStepOf(processUrl("123")), "process")
	assert.equal(transferStepOf(processUrl("123/../../x")), null)
	assert.equal(transferStepOf("https://economy.roblox.com/v1/purchases/products/1"), null)
	assert.equal(transferStepOf(`${INITIATE_URL}?x=1`), null)
})

interface Call {
	url: string
	body: unknown
	token: string | null
}

const fakeFetch = (answers: Array<{ status: number; body?: unknown; csrf?: string } | "network">) => {
	const calls: Call[] = []

	const fetchImpl = (async (url: string, init: RequestInit) => {
		const headers = init.headers as Record<string, string>
		calls.push({ url, body: JSON.parse(String(init.body)), token: headers["X-CSRF-TOKEN"] ?? null })

		const answer = answers.shift()
		if (!answer) {
			throw new Error(`unexpected request to ${url}`)
		}

		if (answer === "network") {
			throw new TypeError("Failed to fetch")
		}

		return new Response(answer.body === undefined ? "" : JSON.stringify(answer.body), {
			status: answer.status,
			headers: answer.csrf ? { "x-csrf-token": answer.csrf } : {},
		})
	}) as typeof fetch

	return { calls, post: clientPost(fetchImpl) }
}

test("A transfer starts, then sends the amount on the id Roblox gave", async () => {
	const { calls, post } = fakeFetch([
		{ status: 200, body: { transferRequestId: "RXT-777", userRelationshipDetail: {} } },
		{ status: 200, body: {} },
	])

	const result = await sendRobuxTransfer(toUserId(156), 25, post)

	assert.deepEqual(result, { kind: "sent", transferId: "777" })
	assert.equal(calls.length, 2)
	assert.equal(calls[0]?.url, INITIATE_URL)
	assert.deepEqual(calls[0]?.body, { transferOrigin: 1, recipientId: 156 })
	assert.equal(calls[1]?.url, processUrl("RXT-777"))
	assert.deepEqual(calls[1]?.body, { robuxAmount: 25 })
})

test("A changed CSRF token is picked up and the request tried once more", async () => {
	const { calls, post } = fakeFetch([
		{ status: 403, csrf: "new-token" },
		{ status: 200, body: { transferRequestId: "RXT-1" } },
		{ status: 200, body: {} },
	])

	assert.equal((await sendRobuxTransfer(toUserId(156), 10, post)).kind, "sent")
	assert.deepEqual(
		calls.map((call) => call.token),
		["old-token", "new-token", "new-token"],
	)
})

test("Nothing is sent when the transfer can't start or the amount is wrong", async () => {
	const refused = fakeFetch([{ status: 400, body: { errors: [{ message: "Recipient not eligible" }] } }])
	const result = await sendRobuxTransfer(toUserId(156), 25, refused.post)

	assert.deepEqual(result, { kind: "failed", message: "Recipient not eligible", unsure: false })
	assert.equal(refused.calls.length, 1)

	const none = fakeFetch([])
	assert.equal((await sendRobuxTransfer(toUserId(156), 9, none.post)).kind, "failed")
	assert.equal((await sendRobuxTransfer(toUserId(156), 10.5, none.post)).kind, "failed")
	assert.equal((await sendRobuxTransfer(toUserId(0), 25, none.post)).kind, "failed")
	assert.equal(none.calls.length, 0)
})

test("A supervised account is sent to ask a parent", async () => {
	const { calls, post } = fakeFetch([
		{ status: 200, body: { transferRequestId: "RXT-42" } },
		{ status: 403, body: { ampRecourseActions: ["ParentConsentRecourse"] } },
		{ status: 200, body: {} },
	])

	const result = await sendRobuxTransfer(toUserId(156), 30, post)
	assert.deepEqual(result, { kind: "parentConsent", transferId: "42" })

	assert.equal(
		await askParentsToSend(result.kind === "parentConsent" ? result.transferId : "", 30, post),
		true,
	)
	assert.equal(calls[2]?.url, PARENT_REQUEST_URL)
	assert.deepEqual(calls[2]?.body, {
		requestType: "SendTransfer",
		requestDetails: { transferType: "Robux", transferId: "42", robuxTransferAmount: 30 },
	})
})

test("A send with no answer says it may have gone through", async () => {
	const { post } = fakeFetch([{ status: 200, body: { transferRequestId: "RXT-5" } }, "network"])
	const result = await sendRobuxTransfer(toUserId(156), 30, post)

	assert.equal(result.kind, "failed")
	assert.equal(result.kind === "failed" && result.unsure, true)
})

test("A server error on the send may have gone through, so there's no Back to send again", async () => {
	const { post } = fakeFetch([
		{ status: 200, body: { transferRequestId: "RXT-5" } },
		{ status: 503, body: { errors: [{ message: "InternalServerError" }] } },
	])
	const result = await sendRobuxTransfer(toUserId(156), 30, post)

	assert.equal(result.kind === "failed" && result.unsure, true)
	assert.ok(result.kind === "failed" && result.message.includes("Check your transactions"))
})

test("Roblox's reason for refusing a send is shown", async () => {
	const { post } = fakeFetch([
		{ status: 200, body: { transferRequestId: "RXT-5" } },
		{
			status: 400,
			body: { failureReason: "DailyLimitExceeded", errorMessage: "You've reached your daily limit." },
		},
	])

	assert.deepEqual(await sendRobuxTransfer(toUserId(156), 30, post), {
		kind: "failed",
		message: "You've reached your daily limit.",
		unsure: false,
	})
})

/** A Post that answers from a script and keeps the steps asked for. Nothing leaves the test. */
const scripted = (...answers: PostAnswer[]) => {
	const steps: TransferStep[] = []
	const post: Post = async (step) => {
		steps.push(step)
		const answer = answers.shift()

		if (!answer) {
			throw new Error(`unexpected ${step}`)
		}

		return answer
	}

	return { steps, post }
}

const started = (id = "RXT-9"): PostAnswer => ({
	kind: "answered",
	status: 200,
	data: { transferRequestId: id },
})
const UNSURE = "Roblox didn't say whether it went through. Check your transactions before you try again."

test("The page side's statuses become named answers", () => {
	assert.deepEqual(pageAnswerOf(-1, null), { kind: "noClient" })
	assert.deepEqual(pageAnswerOf(0, { errorMessage: "Writes are blocked" }), {
		kind: "unanswered",
		data: { errorMessage: "Writes are blocked" },
	})
	assert.deepEqual(pageAnswerOf(200, {}), { kind: "answered", status: 200, data: {} })
	assert.deepEqual(pageAnswerOf(403, null), { kind: "answered", status: 403, data: null })
	assert.deepEqual(answerOf(0, "x"), { kind: "unanswered", data: "x" })
	assert.deepEqual(answerOf(503, "x"), { kind: "answered", status: 503, data: "x" })
})

test("The extension's own post answers the same way", async () => {
	const answered = fakeFetch([{ status: 200, body: { transferRequestId: "RXT-1" } }])
	assert.deepEqual(await answered.post("initiate", { transferOrigin: 1, recipientId: toUserId(156) }), {
		kind: "answered",
		status: 200,
		data: { transferRequestId: "RXT-1" },
	})

	const refused = fakeFetch([{ status: 400, body: { message: "No" } }])
	assert.deepEqual(await refused.post("initiate", { transferOrigin: 1, recipientId: toUserId(156) }), {
		kind: "answered",
		status: 400,
		data: { message: "No" },
	})

	const none = fakeFetch(["network"])
	assert.equal(
		(await none.post("initiate", { transferOrigin: 1, recipientId: toUserId(156) })).kind,
		"unanswered",
	)
})

test("A transfer that can't start sends nothing, whatever the answer", async () => {
	const unanswered = scripted({ kind: "unanswered", data: { errorMessage: "Writes are blocked" } })
	assert.deepEqual(await sendRobuxTransfer(toUserId(156), 25, unanswered.post), {
		kind: "failed",
		message: "Writes are blocked",
		unsure: false,
	})
	assert.deepEqual(unanswered.steps, ["initiate"])

	const silent = scripted({ kind: "unanswered", data: null })
	assert.deepEqual(await sendRobuxTransfer(toUserId(156), 25, silent.post), {
		kind: "failed",
		message: "Roblox wouldn't start the transfer. Nothing was sent.",
		unsure: false,
	})

	const noId = scripted({ kind: "answered", status: 200, data: {} })
	assert.equal((await sendRobuxTransfer(toUserId(156), 25, noId.post)).kind, "failed")
	assert.deepEqual(noId.steps, ["initiate"])

	const refused = scripted({ kind: "answered", status: 403, data: { transferRequestId: "RXT-9" } })
	assert.deepEqual(await sendRobuxTransfer(toUserId(156), 25, refused.post), {
		kind: "failed",
		message: "Roblox wouldn't start the transfer. Nothing was sent.",
		unsure: false,
	})
	assert.deepEqual(refused.steps, ["initiate"], "an id on a refusal isn't used")
})

test("Each answer to the send has its own result", async () => {
	const send = async (answer: PostAnswer) => {
		const { steps, post } = scripted(started(), answer)
		const result = await sendRobuxTransfer(toUserId(156), 25, post)
		assert.deepEqual(steps, ["initiate", "process"])
		return result
	}

	assert.deepEqual(await send({ kind: "answered", status: 200, data: {} }), {
		kind: "sent",
		transferId: "9",
	})
	assert.deepEqual(await send({ kind: "answered", status: 204, data: null }), {
		kind: "sent",
		transferId: "9",
	})
	assert.deepEqual(
		await send({
			kind: "answered",
			status: 403,
			data: { ampRecourseActions: ["ParentConsentRecourse"] },
		}),
		{ kind: "parentConsent", transferId: "9" },
	)
	assert.deepEqual(
		await send({ kind: "unanswered", data: { ampRecourseActions: ["ParentConsentRecourse"] } }),
		{ kind: "parentConsent", transferId: "9" },
		"a parent's consent counts however the answer came",
	)
	assert.deepEqual(await send({ kind: "unanswered", data: null }), {
		kind: "failed",
		message: UNSURE,
		unsure: true,
	})
	assert.deepEqual(await send({ kind: "unanswered", data: { errorMessage: "Verification closed" } }), {
		kind: "failed",
		message: "Verification closed",
		unsure: true,
	})
	assert.deepEqual(
		await send({ kind: "answered", status: 500, data: { errorMessage: "Something broke" } }),
		{ kind: "failed", message: UNSURE, unsure: true },
		"a server error's own message doesn't say whether it went out",
	)
	assert.deepEqual(await send({ kind: "answered", status: 504, data: null }), {
		kind: "failed",
		message: UNSURE,
		unsure: true,
	})
	assert.deepEqual(await send({ kind: "answered", status: 400, data: { message: "Too much" } }), {
		kind: "failed",
		message: "Too much",
		unsure: false,
	})
	assert.deepEqual(await send({ kind: "answered", status: 429, data: null }), {
		kind: "failed",
		message: "Roblox refused the transfer (error 429).",
		unsure: false,
	})
})

test("Asking a parent only counts when Roblox said yes", async () => {
	const yes = scripted({ kind: "answered", status: 200, data: {} })
	assert.equal(await askParentsToSend("RXT-9", 30, yes.post), true)
	assert.deepEqual(yes.steps, ["askParents"])

	assert.equal(await askParentsToSend("9", 30, scripted({ kind: "unanswered", data: null }).post), false)
	assert.equal(
		await askParentsToSend("9", 30, scripted({ kind: "answered", status: 403, data: null }).post),
		false,
	)
	assert.equal(
		await askParentsToSend("9", 30, scripted({ kind: "answered", status: 500, data: null }).post),
		false,
	)

	const bad = scripted()
	assert.equal(await askParentsToSend("not an id", 30, bad.post), false)
	assert.deepEqual(bad.steps, [], "nothing is posted for an id Roblox didn't give")
})
