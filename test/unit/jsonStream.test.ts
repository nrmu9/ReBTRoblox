import { test } from "node:test"
import assert from "node:assert/strict"
import { readLargeObject } from "@/util/jsonStream"

const read = async (text: string, keys: string[] = ["items"]) => {
	const found: Record<string, unknown[]> = {}
	let batches = 0
	const shares: number[] = []
	const lists = Object.fromEntries(
		keys.map((key) => [
			key,
			(items: unknown[]) => {
				batches++
				const list = (found[key] ??= [])
				items.forEach((item) => list.push(item))
			},
		]),
	)
	const rest = await readLargeObject(new Blob([text]), { lists, onProgress: (share) => shares.push(share) })
	return { found, rest, batches, shares }
}

test("A small object reads as JSON.parse reads it", async () => {
	const whole = {
		version: 1,
		items: [{ a: "]},{[" }, 2, null, [3, [4]], 'quote " and \\ slash'],
		after: { deep: [{ x: ":" }] },
		empty: {},
		text: "é 😀",
	}

	for (const text of [JSON.stringify(whole), JSON.stringify(whole, null, "\t")]) {
		const { found, rest } = await read(text)
		assert.deepEqual({ ...rest, ...found }, whole)
	}
})

test("A list many pieces long comes in batches with nothing lost at the seams", async () => {
	// Multi-byte characters and escapes, so some land across two pieces.
	const items = Array.from({ length: 40_000 }, (_, i) => ({ id: i, name: `é"\\😀,]}${i}` }))
	const { found, rest, batches, shares } = await read(JSON.stringify({ first: 1, items, last: "end" }))

	assert.deepEqual(found["items"], items)
	assert.deepEqual(rest, { first: 1, last: "end" })
	assert.ok(batches > 2)
	assert.equal(shares.at(-1), 1)
	assert.deepEqual(
		shares,
		shares.toSorted((a, b) => a - b),
	)
})

test("One value longer than a piece reads whole", async () => {
	const long = "x".repeat(1_500_000)
	assert.deepEqual((await read(JSON.stringify({ items: [long], long }))).rest, { long })
})

test("Empty lists, missing lists and a list that isn't one", async () => {
	assert.deepEqual((await read('{"items":[ ]}')).found, { items: [] })
	assert.deepEqual(await read("{}").then(({ found, rest }) => [found, rest]), [{}, {}])
	assert.deepEqual((await read('{"items":5}')).rest, { items: 5 })
})

test("What isn't a JSON object throws", async () => {
	for (const text of [
		"",
		"hello",
		"[1]",
		'"text"',
		'{"a":1',
		'{"a":1}}',
		'{"a" 1}',
		'{"items":[1,2}',
		'{"items":[1,,2]}',
		'{"a":tru}',
		"{1:2}",
	]) {
		const result: unknown = await read(text).catch((err: unknown) => err)
		assert.ok(result instanceof SyntaxError, text)
	}
})

test("A key named __proto__ stays a plain value", async () => {
	const { rest } = await read('{"__proto__":{"bad":1}}')
	assert.equal(Object.getPrototypeOf(rest), Object.prototype)
	assert.equal("bad" in rest, false)
})
