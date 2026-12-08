import { contentScript } from "@/platform/messaging"
import { rememberNamesWith } from "@/features/activity/users"
import { type FoundName, openDb } from "@/features/activity/store"
import { isPeopleEvent, type PeopleEvent } from "@/features/activity/events"
import { readState } from "@/features/activity/state"
import type { UserId } from "@/api/ids"

/** The last name this log saw for each person. A watched profile wins over the latest event naming them. */
const knownNames = async (ids: readonly UserId[]): Promise<FoundName[]> => {
	const db = await openDb()
	const tx = db.transaction(["events", "state"])
	const reads = ids.filter(Number.isSafeInteger).map((id) => ({
		id,
		profile: tx
			.store("state")
			.get(`profile:${id}`)
			.then((value) => readState(`profile:${id}`, value)),
		events: tx.store("events").index("other").getAll(id),
	}))
	const found: FoundName[] = []

	for (const read of reads) {
		const profile = await read.profile

		if (profile) {
			found.push({ id: read.id, name: profile.name, displayName: profile.displayName })
			continue
		}

		const latest = (await read.events)
			.filter(isPeopleEvent)
			.filter((event) => event.name)
			.reduce<PeopleEvent | null>((best, event) => (!best || event.at > best.at ? event : best), null)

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
