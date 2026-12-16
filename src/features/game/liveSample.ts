import { MINUTE } from "@/util/time"

// Roblox answers game counts from caches that disagree, so a polled count can flip.

const RECENT = MINUTE
// This many samples in a row agreeing is believed, even on a value seen before.
const AGREE = 4

/** A recent value other than the shown one is a stale cache, unless samples agree on it. */
export const createSettler = () => {
	const seenAt = new Map<number, number>()
	const lastFew: number[] = []
	let shown: number | undefined

	return (value: number, now: number): number => {
		lastFew.push(value)
		lastFew.splice(0, lastFew.length - AGREE)

		const stale = (seenAt.get(value) ?? -Infinity) > now - RECENT
		const agreed = lastFew.length === AGREE && lastFew.every((sample) => sample === value)

		if (shown === undefined || agreed || (value !== shown && !stale)) {
			shown = value
		}

		seenAt.set(value, now)

		for (const [old, at] of seenAt) {
			if (at <= now - RECENT) {
				seenAt.delete(old)
			}
		}

		return shown
	}
}

/** The number the page already shows, or null for a shortened one such as "8.4M+". */
export const pageNumber = (text: string): number | null =>
	/^\d{1,3}(?:,?\d{3})*$/.test(text.trim()) ? Number(text.replace(/\D/g, "")) : null

export const rampValue = (from: number, to: number, elapsed: number, duration: number): number =>
	elapsed >= duration ? to : Math.round(from + (to - from) * Math.max(0, elapsed / duration))
