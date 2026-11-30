import { test } from "node:test"
import assert from "node:assert/strict"
import { parseMove, parseMoveTypes } from "@/features/spending/moveData"

const USER = 864

// As Roblox's transaction history answers, from real ones.
const devEx = {
	id: 0,
	idHash: "abc",
	transactionType: "Cash Out",
	created: "2026-11-01T19:29:28.73Z",
	agent: { id: 1, type: "User", name: "Roblox" },
	details: { status: "Completed" },
	currency: { amount: -656787, type: "Robux" },
}

const transfer = (amount: number, role: "Sender" | "Receiver") => ({
	id: 0,
	idHash: `t${amount}`,
	transactionType: "CurrencyTransfer",
	created: "2026-11-29T17:32:32.915Z",
	agent: { id: 1, type: "User", name: "Roblox" },
	details: {
		transferRole: role,
		senderTargetType: 1,
		senderTargetId: "864",
		receiverTargetType: 1,
		receiverTargetId: "1912974620",
		counterPartyName: "ruby",
	},
	currency: { amount, type: "Robux" },
})

test("DevEx and other outgoing kinds keep Robux positive and the kind says where they went", () => {
	assert.deepEqual(parseMove(devEx, "DevEx", USER), {
		userId: USER,
		id: "abc",
		kind: "DevEx",
		at: Date.parse("2026-11-01T19:29:28.73Z"),
		robux: 656787,
	})

	const restored = { ...devEx, currency: { amount: 243, type: "Robux" } }
	assert.equal(parseMove(restored, "CSAdjustment", USER)?.kind, "Returned")
	assert.equal(parseMove({ ...devEx, currency: { amount: 0 } }, "DevEx", USER), null)
})

test("Sent transfers come out of the transfer history; received ones are left to earnings", () => {
	const sent = parseMove(transfer(-500, "Sender"), "CurrencyTransfer", USER)

	assert.equal(sent?.kind, "CurrencyTransferSent")
	assert.equal(sent?.robux, 500)
	assert.equal(sent?.creatorId, 1912974620)
	assert.equal(sent?.creatorType, "User")
	assert.equal(sent?.creatorName, "ruby")
	assert.equal(parseMove(transfer(48, "Receiver"), "CurrencyTransfer", USER), null)
	assert.equal(
		parseMove(transfer(-1000, "Sender"), "RobloxSelectTransfer", USER)?.kind,
		"RobloxSelectTransferSent",
	)
})

test("Only kinds the history has are read", () => {
	assert.deepEqual(parseMoveTypes({ HasDevEx: true, HasAdSpend: false, HasCSAdjustment: true }), [
		"DevEx",
		"CSAdjustment",
	])
})
