import { test } from "node:test"
import assert from "node:assert/strict"
import {
	addLabel,
	deleteLabel,
	editLabel,
	EMPTY_BOOK,
	isFull,
	labelCounts,
	labelNameProblem,
	labelsOf,
	MAX_LABELLED,
	MAX_LABELS,
	LABEL_BOOK,
	setPersonLabel,
	type LabelBook,
} from "@/features/profile/labelBook"
import { orderFriends, statusRank } from "@/features/profile/friendSort"
import { decodeJson, encodeJson } from "@/platform/settings/json"
import { toUserId } from "@/api/ids"

const made = (book: LabelBook, name: string, color: "red" | "blue" | "green" = "blue") => {
	const result = addLabel(book, name, color)
	assert.ok(result, `${name} should be added`)
	return result
}

const sample = () => {
	const family = made(EMPTY_BOOK, "Family", "red")
	const school = made(family.book, "School", "blue")
	let book = school.book
	book = setPersonLabel(book, toUserId(10), family.id, true)
	book = setPersonLabel(book, toUserId(10), school.id, true)
	book = setPersonLabel(book, toUserId(20), school.id, true)
	return { book, family: family.id, school: school.id }
}

test("labels are added with the next id and a cleaned-up name", () => {
	const first = made(EMPTY_BOOK, "  Best   friends  ")
	const second = made(first.book, "Trading")

	assert.equal(first.id, 1)
	assert.equal(second.id, 2)
	assert.deepEqual(
		second.book.labels.map((label) => label.name),
		["Best friends", "Trading"],
	)
	assert.equal(made(EMPTY_BOOK, "x".repeat(40)).book.labels[0]?.name.length, 24)
})

test("a name that is empty or already used is refused", () => {
	const { book } = sample()

	assert.equal(addLabel(book, "   ", "red"), null)
	assert.equal(addLabel(book, "family", "red"), null)
	assert.equal(labelNameProblem(book, "FAMILY"), "You already have a label with that name")
	assert.equal(labelNameProblem(book, "Family", 1), null)
	assert.equal(labelNameProblem(book, ""), "Give the label a name")
})

test("there is a limit on how many labels there are", () => {
	let book = EMPTY_BOOK

	for (let i = 0; i < MAX_LABELS; i++) {
		book = made(book, `Label ${i}`).book
	}

	assert.equal(addLabel(book, "One more", "red"), null)
})

test("people get and lose labels, and are dropped with none left", () => {
	const { book, family, school } = sample()

	assert.deepEqual(
		labelsOf(book, toUserId(10)).map((label) => label.name),
		["Family", "School"],
	)
	assert.equal(
		setPersonLabel(book, toUserId(10), family, true),
		book,
		"giving a label twice changes nothing",
	)
	assert.equal(
		setPersonLabel(book, toUserId(10), 99, true),
		book,
		"a label that doesn't exist changes nothing",
	)

	const without = setPersonLabel(
		setPersonLabel(book, toUserId(10), family, false),
		toUserId(10),
		school,
		false,
	)
	assert.equal(without.people.has(10), false)
	assert.deepEqual(labelsOf(without, toUserId(10)), [])
})

test("renaming and recolouring keep who has the label", () => {
	const { book, school } = sample()
	const renamed = editLabel(book, school, { name: "Class", color: "green" })

	assert.deepEqual(labelsOf(renamed, toUserId(20)), [{ id: school, name: "Class", color: "green" }])
	assert.equal(
		editLabel(book, school, { name: "Family" }).labels[1]?.name,
		"School",
		"a taken name is kept out",
	)
	assert.equal(editLabel(book, school, { name: " " }).labels[1]?.name, "School")
})

test("deleting a label takes it off everyone", () => {
	const { book, family, school } = sample()
	const after = deleteLabel(book, school)

	assert.deepEqual(
		after.labels.map((label) => label.id),
		[family],
	)
	assert.deepEqual(after.people.get(10), [family])
	assert.equal(after.people.has(20), false, "someone with only that label is dropped")
	assert.deepEqual(labelCounts(after), new Map([[family, 1]]))
	assert.deepEqual(
		labelCounts(book),
		new Map([
			[family, 1],
			[school, 2],
		]),
	)
})

test("there is a limit on how many people have labels", () => {
	const { book: start, family } = sample()
	let book = start

	for (let userId = 1000; book.people.size < MAX_LABELLED; userId++) {
		book = setPersonLabel(book, toUserId(userId), family, true)
	}

	assert.equal(isFull(book, toUserId(5)), true)
	assert.equal(isFull(book, toUserId(10)), false, "someone with labels can still get more")
	assert.equal(setPersonLabel(book, toUserId(5), family, true), book)
})

test("the book is stored compactly and reads back the same", () => {
	const { book } = sample()
	const text = encodeJson(LABEL_BOOK, book)

	assert.equal(text, '{"l":[[1,"Family","red"],[2,"School","blue"]],"u":{"10":[1,2],"20":[2]}}')
	assert.deepEqual(decodeJson(LABEL_BOOK, text), book)
	assert.equal(encodeJson(LABEL_BOOK, EMPTY_BOOK), "")
})

test("reading what was stored never throws and keeps what makes sense", () => {
	for (const bad of [undefined, "", "{", "[]", "null", "5", '"text"', '{"l":{}}', '{"u":[]}']) {
		assert.deepEqual(decodeJson(LABEL_BOOK, bad), EMPTY_BOOK, String(bad))
	}

	const book = decodeJson(
		LABEL_BOOK,
		JSON.stringify({
			v: 2,
			l: [
				[1, "Family", "red"],
				[1, "Duplicate id", "blue"],
				[2, "  ", "blue"],
				[3, "Later colour", "cyan"],
				[-4, "Bad id", "red"],
				["5", "String id", "red"],
				{ id: 6, name: "Object form" },
				[7, "Extra fields", "pink", true],
			],
			u: {
				"10": [1, 3, 3, 9],
				"20": [9],
				"-5": [1],
				"1.5": [1],
				"007": [1],
				abc: [1],
				"30": "1",
				"40": [7],
			},
		}),
	)

	assert.deepEqual(book.labels, [
		{ id: 1, name: "Family", color: "red" },
		{ id: 3, name: "Later colour", color: "gray" },
		{ id: 7, name: "Extra fields", color: "pink" },
	])
	assert.deepEqual(
		[...book.people],
		[
			[10, [1, 3]],
			[40, [7]],
		],
	)
})

test("status order puts games first, then online, then Studio, then offline", () => {
	assert.deepEqual([2, 1, 3, 0, undefined].map(statusRank), [0, 1, 2, 3, 3])

	const presence = new Map([
		[1, 0],
		[2, 1],
		[3, 2],
		[4, 3],
		[5, 2],
		[6, 1],
	])

	assert.deepEqual(orderFriends([1, 2, 3, 4, 5, 6, 7], "status", { presence }), [3, 5, 2, 6, 4, 1, 7])
})

test("pinned friends stay first, in pin order, whatever the sort", () => {
	const presence = new Map([
		[1, 2],
		[2, 0],
		[3, 0],
	])

	assert.deepEqual(orderFriends([1, 2, 3, 4], "status", { presence }, [3, 2]), [3, 2, 1, 4])
	assert.deepEqual(
		orderFriends([1, 2, 3], "default", {}, [9, 3]),
		[3, 1, 2],
		"pins not in the list are skipped",
	)
	assert.deepEqual(orderFriends([1, 1, 2], "default", {}), [1, 2])
})

test("name order is by display name, then username, ignoring case", () => {
	const names = new Map([
		[1, { displayName: "bob", name: "zed" }],
		[2, { displayName: "Alice", name: "alice2" }],
		[3, { displayName: "Bob", name: "abe" }],
		[4, { displayName: "Player10", name: "p10" }],
		[5, { displayName: "Player9", name: "p9" }],
	])

	assert.deepEqual(orderFriends([1, 2, 3, 4, 5, 6], "name", { names }), [2, 3, 1, 5, 4, 6])
})

test("recently online puts whoever is on now first, then the newest last seen", () => {
	const presence = new Map([
		[1, 0],
		[2, 1],
		[3, 0],
		[4, 2],
		[5, 0],
	])
	const lastOnline = new Map([
		[1, 100],
		[3, 300],
	])

	assert.deepEqual(orderFriends([1, 2, 3, 4, 5], "recent", { presence, lastOnline }), [4, 2, 3, 1, 5])
})

test("the default order and ties keep the order they came in", () => {
	assert.deepEqual(orderFriends([5, 3, 9], "default", {}), [5, 3, 9])
	assert.deepEqual(orderFriends([5, 3, 9], "status", {}), [5, 3, 9])
	assert.deepEqual(orderFriends([5, 3, 9], "name", {}), [5, 3, 9])
})
