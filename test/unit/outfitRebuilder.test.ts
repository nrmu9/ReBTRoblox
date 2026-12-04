import { test } from "node:test"
import assert from "node:assert/strict"
import { createRebuilder } from "@/features/avatar/outfitDialog"

type Entry = { target: Element; isIntersecting: boolean }

class FakeObserver {
	static last: FakeObserver
	observed = new Set<Element>()

	constructor(private readonly report: (entries: Entry[]) => void) {
		FakeObserver.last = this
	}

	observe(target: Element) {
		this.observed.add(target)
	}

	unobserve(target: Element) {
		this.observed.delete(target)
	}

	disconnect() {
		this.observed.clear()
	}

	show(targets: Element[], isIntersecting = true) {
		this.report(targets.map((target) => ({ target, isIntersecting })))
	}
}

globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** Jobs that end when told to, counting how many run at once. */
const jobs = (count: number) => {
	const finish: Array<() => void> = []
	const started: number[] = []
	let running = 0
	let most = 0

	const make = (index: number) => () =>
		new Promise<void>((resolve) => {
			started.push(index)
			running++
			most = Math.max(most, running)
			finish[index] = () => {
				running--
				resolve()
			}
		})

	return {
		targets: Array.from({ length: count }, () => ({}) as Element),
		make,
		started,
		finish: async (index: number) => {
			finish[index]?.()
			await settle()
		},
		get most() {
			return most
		},
	}
}

test("no more than six pictures are rebuilt at once, and the rest follow as they finish", async () => {
	const rebuilder = createRebuilder({} as HTMLElement, new AbortController().signal)
	const work = jobs(10)
	work.targets.forEach((target, index) => rebuilder.add(target, work.make(index)))

	FakeObserver.last.show(work.targets)
	await settle()
	assert.deepEqual(work.started, [0, 1, 2, 3, 4, 5])

	await work.finish(2)
	assert.deepEqual(work.started, [0, 1, 2, 3, 4, 5, 6])

	for (const index of [0, 1, 3, 4, 5, 6, 7, 8]) {
		await work.finish(index)
	}

	assert.equal(work.started.length, 10)
	assert.equal(work.most, 6)
})

test("only cards in view are rebuilt", async () => {
	const rebuilder = createRebuilder({} as HTMLElement, new AbortController().signal)
	const work = jobs(9)
	work.targets.forEach((target, index) => rebuilder.add(target, work.make(index)))
	const [, , , , , , sixth, seventh, eighth] = work.targets as [...Element[]]

	FakeObserver.last.show(work.targets.slice(0, 6))
	// Scrolled past while every place was taken.
	FakeObserver.last.show([sixth as Element])
	FakeObserver.last.show([sixth as Element], false)
	FakeObserver.last.show([seventh as Element])
	await settle()
	await work.finish(0)
	assert.deepEqual(work.started, [0, 1, 2, 3, 4, 5, 7])

	await work.finish(1)
	assert.deepEqual(work.started.length, 7, "a card never in view waits")

	FakeObserver.last.show([eighth as Element])
	await settle()
	assert.deepEqual(work.started, [0, 1, 2, 3, 4, 5, 7, 8])
})

test("nothing more starts once the dialog has closed", async () => {
	const closed = new AbortController()
	const rebuilder = createRebuilder({} as HTMLElement, closed.signal)
	const work = jobs(8)
	work.targets.forEach((target, index) => rebuilder.add(target, work.make(index)))

	FakeObserver.last.show(work.targets)
	await settle()
	closed.abort()
	await work.finish(0)

	assert.equal(work.started.length, 6)
})
