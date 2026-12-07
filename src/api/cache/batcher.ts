// A short-lived cache in front of a batch endpoint: identical asks share one request,
// asks made close together go in one batched request, and answers are kept for a while.

export interface Ask {
	/** Aborting only drops this caller, who gets null; a batch others wait on still goes. */
	signal?: AbortSignal | null | undefined
	/** Skips a kept answer, still sharing one on its way. */
	fresh?: boolean | undefined
}

export interface BatcherOptions<K, V> {
	/** Most keys one request may carry. */
	max: number
	/** Requests sent at once for a list longer than max; one unless given. */
	atOnce?: number
	/** Ms an answer is kept. */
	ttl: number
	/** Ms to gather keys before sending. */
	wait?: number
	/** The cache key; equal keys are asked once. */
	key: (key: K) => string
	/** Keys that can't share a request go in different groups. */
	group?: (key: K) => string
	/** One request for these keys, answered by `key`; a key left out answers null, a throw fails them all. */
	load: (keys: K[]) => Promise<ReadonlyMap<string, V>>
	/** Answers that aren't kept still reach whoever asked. */
	keep?: (value: V) => boolean
	/** Answers asked again a little later, such as thumbnails still being made. */
	again?: { when: (value: V) => boolean; tries: number; wait: number }
	now?: () => number
}

interface Entry<K, V> {
	key: K
	promise: Promise<V | null>
	resolve: (value: V | null) => void
	/** When it was answered, or null while it is on its way. */
	at: number | null
	value?: V
	/** Callers with a signal still waiting; null once one waits without a signal. */
	waiters: number | null
	queued: boolean
	/** By Date.now(), not options.now. */
	due: number
	tries: number
}

export const DEFAULT_WAIT = 16

// Timers can fire slightly early.
const DUE_SLACK = 2

export class Batcher<K, V> {
	private readonly entries = new Map<string, Entry<K, V>>()
	private readonly queues = new Map<string, Entry<K, V>[]>()
	private readonly timers = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>()
	private sweptAt = 0

	constructor(private readonly options: BatcherOptions<K, V>) {}

	private now(): number {
		return this.options.now?.() ?? Date.now()
	}

	private live(entry: Entry<K, V> | undefined): entry is Entry<K, V> {
		return !!entry && (entry.at === null || this.now() - entry.at < this.options.ttl)
	}

	/** One answer; null when there is none, the request failed or the signal aborted. Never throws. */
	get(key: K, { signal, fresh }: Ask = {}): Promise<V | null> {
		if (signal?.aborted) {
			return Promise.resolve(null)
		}

		const id = this.options.key(key)
		let entry = this.entries.get(id)

		if (!this.live(entry) || (fresh && entry.at !== null)) {
			let resolve!: (value: V | null) => void
			const promise = new Promise<V | null>((done) => (resolve = done))
			entry = { key, promise, resolve, at: null, waiters: 0, queued: false, due: 0, tries: 0 }
			this.entries.set(id, entry)
			this.enqueue(entry, this.options.wait ?? DEFAULT_WAIT)
		}

		return this.wait(entry, signal)
	}

	/** Answers by cache key, leaving out the ones there are none for. */
	async getMany(keys: readonly K[], ask: Ask = {}): Promise<Map<string, V>> {
		const answers = await Promise.all(keys.map((key) => this.get(key, ask)))
		const out = new Map<string, V>()

		keys.forEach((key, index) => {
			const answer = answers[index]
			if (answer !== null && answer !== undefined) {
				out.set(this.options.key(key), answer)
			}
		})

		return out
	}

	/** A kept answer, without asking. */
	peek(key: K): V | undefined {
		const entry = this.entries.get(this.options.key(key))
		return this.live(entry) && entry.at !== null ? entry.value : undefined
	}

	/** Keeps an answer got some other way, such as one Roblox's own page fetched. */
	set(key: K, value: V): void {
		const id = this.options.key(key)
		const entry = this.entries.get(id)

		if (entry?.at === null) {
			// Whoever waits gets this now; an unsent request is dropped, a sent one's answer ignored.
			this.unqueue(entry)
			this.settle(id, entry, value)
			return
		}

		if (this.options.keep?.(value) !== false) {
			this.entries.set(id, {
				key,
				promise: Promise.resolve(value),
				resolve: () => {},
				at: this.now(),
				value,
				waiters: null,
				queued: false,
				due: 0,
				tries: 0,
			})
		}
	}

	/** Drops one kept answer, or all of them; requests on their way still answer their callers. */
	forget(key?: K): void {
		const ids = key === undefined ? [...this.entries.keys()] : [this.options.key(key)]

		for (const id of ids) {
			if (this.entries.get(id)?.at !== null) {
				this.entries.delete(id)
			}
		}
	}

	private wait(entry: Entry<K, V>, signal: AbortSignal | null | undefined): Promise<V | null> {
		if (entry.at !== null) {
			return entry.promise
		}

		if (!signal) {
			entry.waiters = null
			return entry.promise
		}

		if (entry.waiters !== null) {
			entry.waiters++
		}

		return new Promise((resolve) => {
			const onAbort = () => {
				resolve(null)
				this.drop(entry)
			}

			signal.addEventListener("abort", onAbort, { once: true })
			void entry.promise.then((value) => {
				signal.removeEventListener("abort", onAbort)
				resolve(value)
			})
		})
	}

	/** Nobody waits any more: still unsent, it is taken out of its batch. */
	private drop(entry: Entry<K, V>) {
		if (entry.waiters === null || --entry.waiters > 0 || !entry.queued) {
			return
		}

		this.unqueue(entry)

		const id = this.options.key(entry.key)
		if (this.entries.get(id) === entry) {
			this.entries.delete(id)
		}
		entry.resolve(null)
	}

	private groupOf(key: K): string {
		return this.options.group?.(key) ?? ""
	}

	private unqueue(entry: Entry<K, V>) {
		const queue = this.queues.get(this.groupOf(entry.key))
		const index = queue?.indexOf(entry) ?? -1

		if (queue && index >= 0) {
			queue.splice(index, 1)
		}
		entry.queued = false
	}

	private enqueue(entry: Entry<K, V>, wait: number) {
		const group = this.groupOf(entry.key)
		const queue = this.queues.get(group) ?? []
		this.queues.set(group, queue)
		queue.push(entry)
		entry.queued = true
		entry.due = Date.now() + wait

		this.schedule(group, entry.due)
	}

	private schedule(group: string, at: number) {
		const current = this.timers.get(group)

		if (current && current.at <= at) {
			return
		}

		clearTimeout(current?.timer)
		this.timers.set(group, {
			at,
			timer: setTimeout(() => void this.flush(group), Math.max(0, at - Date.now())),
		})
	}

	private sweep() {
		const now = this.now()

		if (now - this.sweptAt < this.options.ttl) {
			return
		}

		this.sweptAt = now

		for (const [id, entry] of this.entries) {
			if (!this.live(entry)) {
				this.entries.delete(id)
			}
		}
	}

	private async flush(group: string) {
		this.timers.delete(group)
		this.sweep()

		const ready = Date.now() + DUE_SLACK
		const waiting = (this.queues.get(group) ?? []).filter((entry) => entry.queued)
		const queue = waiting.filter((entry) => entry.due <= ready)
		const later = waiting.filter((entry) => entry.due > ready)

		if (later.length) {
			this.queues.set(group, later)
			this.schedule(
				group,
				later.reduce((soonest, entry) => Math.min(soonest, entry.due), Infinity),
			)
		} else {
			this.queues.delete(group)
		}

		let start = 0

		// A few batches at a time, so a long list never means many requests at once.
		const sendRest = async () => {
			while (start < queue.length) {
				const batch = queue.slice(start, start + this.options.max).filter((entry) => entry.queued)
				start += this.options.max

				for (const entry of batch) {
					entry.queued = false
				}

				if (batch.length) {
					await this.send(batch)
				}
			}
		}

		await Promise.all(Array.from({ length: this.options.atOnce ?? 1 }, sendRest))
	}

	private async send(batch: Entry<K, V>[]) {
		let answers: ReadonlyMap<string, V> | null

		try {
			answers = await this.options.load(batch.map((entry) => entry.key))
		} catch {
			answers = null
		}

		const again = this.options.again

		for (const entry of batch) {
			const id = this.options.key(entry.key)
			const value = answers?.get(id) ?? null

			if (value !== null && again?.when(value) && entry.tries < again.tries && entry.at === null) {
				entry.tries++
				this.enqueue(entry, again.wait)
			} else {
				this.settle(id, entry, value)
			}
		}
	}

	private settle(id: string, entry: Entry<K, V>, value: V | null) {
		if (entry.at !== null) {
			return
		}

		entry.at = this.now()
		entry.resolve(value)

		if (value === null || this.options.keep?.(value) === false) {
			if (this.entries.get(id) === entry) {
				this.entries.delete(id)
			}
		} else {
			entry.value = value
		}
	}
}
