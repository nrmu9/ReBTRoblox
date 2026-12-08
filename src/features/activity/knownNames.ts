import { contentScript } from "@/platform/messaging"
import { rememberNamesWith } from "@/features/activity/users"
import { type ActivityEvent, done, type FoundName, openDb } from "@/features/activity/store"

/** The last name this log saw for each person. A watched profile wins over the latest event naming them. */
const knownNames = async (ids: readonly number[]): Promise<FoundName[]> => {
	const db = await openDb()
	const tx = db.transaction(["events", "state"])
	const reads = ids.filter(Number.isSafeInteger).map((id) => ({
		id,
		profile: done<{ name?: unknown; displayName?: unknown } | undefined>(
			tx.objectStore("state").get(`profile:${id}`),
		),
		events: done<ActivityEvent[]>(tx.objectStore("events").index("other").getAll(id)),
	}))
	const found: FoundName[] = []

	for (const read of reads) {
		const profile = await read.profile

		if (typeof profile?.name === "string") {
			const displayName = typeof profile.displayName === "string" ? profile.displayName : profile.name
			found.push({ id: read.id, name: profile.name, displayName })
			continue
		}

		const latest = (await read.events)
			.filter((event) => event.name)
			.reduce<ActivityEvent | null>((best, event) => (!best || event.at > best.at ? event : best), null)

		if (latest?.name) {
			found.push({ id: read.id, name: latest.name, displayName: latest.displayName || latest.name })
		}
	}

	return found
}

rememberNamesWith(knownNames)

contentScript.listenAll({
	activityKnownNames(ids, respond) {
		void knownNames(Array.isArray(ids) ? ids : []).then(respond, (err) => {
			console.error(err)
			respond(null)
		})
	},
})
