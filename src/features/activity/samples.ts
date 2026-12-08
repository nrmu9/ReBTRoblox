// Players are saved every check. Other counts are saved only when changed and drawn at each check's time.

export interface Point {
	at: number
	value: number
}

/** The longest a count goes unsaved, so a chart's period always reaches back to one. */
export const SAMPLE_HOLD = 6 * 60 * 60e3

export const sampleDue = (last: Point | undefined, value: number, now: number): boolean =>
	!last || last.value !== value || now - last.at >= SAMPLE_HOLD

/** A count at each of `times`, oldest first. Each takes the last value saved at or before it. */
export const heldAt = (saved: Point[], times: number[]): Point[] => {
	const points: Point[] = []
	let next = 0
	let held: Point | undefined

	for (const at of times) {
		for (let sample = saved[next]; sample && sample.at <= at; sample = saved[++next]) {
			held = sample
		}

		if (held) {
			points.push({ at, value: held.value })
		}
	}

	return points
}
