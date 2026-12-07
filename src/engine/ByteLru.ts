export class ByteLru<V> {
	private readonly entries = new Map<string, { value: V; size: number }>()
	private total = 0

	constructor(private readonly budget: number) {}

	get size() {
		return this.entries.size
	}

	get bytes() {
		return this.total
	}

	get(key: string): V | undefined {
		const entry = this.entries.get(key)

		if (!entry) {
			return undefined
		}

		this.entries.delete(key)
		this.entries.set(key, entry)
		return entry.value
	}

	set(key: string, value: V, size = 0) {
		this.delete(key)
		this.entries.set(key, { value, size })
		this.total += size
		this.trim()
	}

	resize(key: string, value: V, size: number) {
		const entry = this.entries.get(key)

		if (entry?.value !== value) {
			return
		}

		this.total += size - entry.size
		entry.size = size
		this.trim()
	}

	delete(key: string, value?: V) {
		const entry = this.entries.get(key)

		if (!entry || (value !== undefined && entry.value !== value)) {
			return
		}

		this.entries.delete(key)
		this.total -= entry.size
	}

	private trim() {
		for (const key of this.entries.keys()) {
			if (this.total <= this.budget || this.entries.size <= 1) {
				break
			}

			this.delete(key)
		}
	}
}
