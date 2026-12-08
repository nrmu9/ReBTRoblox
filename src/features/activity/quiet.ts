import type { PresenceSegment } from "@/features/activity/presence"
import { Presence } from "@/api/enums"

export interface QuietStretch {
	from: number
	to: number
	/** The watcher's checks that found them offline. 0 when only Roblox's pages saw it. */
	checks: number
}

// Shorter offline spells are the gaps between a day's online time, which the day rows show already.
export const QUIET_MIN = 12 * 60 * 60e3

/** Long spells seen only offline, from the first offline sighting to the last before they came back. */
export const quietStretches = (segments: readonly PresenceSegment[]): QuietStretch[] => {
	const stretches: QuietStretch[] = []
	let run: QuietStretch | null = null

	for (const segment of segments) {
		if (segment.type !== Presence.Offline) {
			run = null
		} else if (run) {
			run.to = Math.max(run.to, segment.to)
			run.checks += segment.checks ?? 0
		} else {
			run = { from: segment.from, to: segment.to, checks: segment.checks ?? 0 }
			stretches.push(run)
		}
	}

	return stretches.filter((stretch) => stretch.to - stretch.from >= QUIET_MIN)
}
