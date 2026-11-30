/** Open layers, newest last. Each push returns its own removal, so layers can close in any order. */
export interface LayerStack<T> {
	push(layer: T): () => void
	top(): T | undefined
	readonly size: number
}

export const createLayerStack = <T>(): LayerStack<T> => {
	// Wrapped, so the same handler pushed twice is still two layers.
	const entries: Array<{ layer: T }> = []

	return {
		push(layer) {
			const entry = { layer }
			entries.push(entry)

			return () => {
				const index = entries.indexOf(entry)

				if (index >= 0) {
					entries.splice(index, 1)
				}
			}
		},
		top: () => entries.at(-1)?.layer,
		get size() {
			return entries.length
		},
	}
}

/**
 * Where Tab moves inside a focus trap, given how many stops it has and which one has focus (-1 for
 * none). Null leaves it to the browser; -1 means the trap itself, when it has no stops.
 */
export const trapTarget = (count: number, current: number, backwards: boolean): number | null => {
	if (count === 0) {
		return -1
	}

	if (current < 0) {
		return backwards ? count - 1 : 0
	}

	if (backwards && current === 0) {
		return count - 1
	}

	if (!backwards && current === count - 1) {
		return 0
	}

	return null
}
