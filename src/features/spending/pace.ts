// Keeps the history scan under Roblox's limit of 5 pages a minute, which its own page's lists share.

export interface PaceState {
	/** Nothing is read before this, after Roblox turned a page away. */
	restUntil: number
	/** Pages turned away in a row. */
	turnedAway: number
}

export interface PaceDeps {
	load: () => Promise<PaceState | null>
	save: (state: PaceState) => void
	/** Called every few seconds of a wait too, as Chrome stops an idle background. */
	stayAwake: () => Promise<unknown>
	wait: (ms: number) => Promise<void>
	now: () => number
}

const GAP = 15e3
// With the transactions page open, most of the limit is left to it.
const GAP_ON_PAGE = 30e3
const PAGE_OPEN_FOR = 2 * 60e3
const AWAKE_EVERY = 10e3
const REST = 2 * 60e3
const LONGEST_REST = 30 * 60e3

export const createPace = ({ load, save, stayAwake, wait, now }: PaceDeps) => {
	let nextAt = 0
	let pageAskedAt = -Infinity
	let state: PaceState | null = null

	const read = async () => (state ??= (await load()) ?? { restUntil: 0, turnedAway: 0 })

	return {
		/** A transactions page asked for something. */
		pageAsked: () => {
			pageAskedAt = now()
		},

		resting: async () => (await read()).restUntil > now(),

		/** Resolves when the next page may be read. */
		turn: async () => {
			for (let left = nextAt - now(); left > 0; left = nextAt - now()) {
				await stayAwake()
				await wait(Math.min(left, AWAKE_EVERY))
			}

			nextAt = now() + (now() - pageAskedAt < PAGE_OPEN_FOR ? GAP_ON_PAGE : GAP)
		},

		answered: async () => {
			if ((await read()).turnedAway) {
				state = { restUntil: 0, turnedAway: 0 }
				save(state)
			}
		},

		/** Roblox turned a page away: rests at least as long as it asks, longer each time in a row. */
		limited: async (asked: number) => {
			const { turnedAway } = await read()
			const rest = Math.max(asked, Math.min(REST * 2 ** turnedAway, LONGEST_REST))
			state = { restUntil: now() + rest, turnedAway: turnedAway + 1 }
			save(state)
		},
	}
}
