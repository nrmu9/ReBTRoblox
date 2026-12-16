import { defineDb } from "@/platform/dbDef"
import { openDb } from "@/platform/idb"
import { field } from "@/api/check"

const results: { name: string; pass: boolean; detail: string }[] = []
const check = (name: string, pass: boolean, detail = "") => results.push({ name, pass, detail })

const report = (extra = "") => {
	const lines = results.map(
		(r) => (r.pass ? "PASS " : "FAIL ") + r.name + (r.detail ? " (" + r.detail + ")" : ""),
	)
	const out = document.createElement("pre")
	out.id = "results"
	out.textContent = lines.join("\n") + extra
	document.body.append(out)
	document.title = extra ? "ERROR" : results.every((r) => r.pass) ? "ALL PASS" : "SOME FAIL"
}

const readRow = (value: unknown) => {
	const at = field(value, "at")
	return typeof at === "number" ? { at } : null
}

const def = defineDb({
	name: "btr-idb-test",
	version: 1,
	stores: { rows: { read: readRow, keyPath: "id", autoIncrement: true, indexes: { at: "at" } } },
})

const run = async () => {
	await new Promise((resolve, reject) => {
		const gone = indexedDB.deleteDatabase(def.name)
		gone.onsuccess = resolve
		gone.onerror = reject
	})

	const db = await openDb(def)
	const fill = db.transaction("rows", "readwrite")
	// Ids and times disagree on order, as records of several people do.
	for (let i = 0; i < 1000; i++) {
		fill.store("rows").add({ at: (i * 7) % 1000 })
	}
	await fill.committed()

	const before = IDBKeyRange.upperBound(600, true)
	const found: number[] = []

	do {
		const tx = db.transaction("rows", "readwrite")
		found.push(await tx.store("rows").index("at").deleteSome(before, 250))
		await tx.committed()
	} while (found.at(-1) === 250)

	check("batches go on until nothing is left in range", found.join() === "250,250,100", found.join())

	const left = await db.transaction("rows").store("rows").getAll()
	check(
		"only records in range are deleted",
		left.length === 400 && left.every((row) => row.at >= 600),
		String(left.length),
	)
}

run()
	.then(() => report())
	.catch((err) => report("\nTHREW: " + String((err instanceof Error && err.stack) || err)))
