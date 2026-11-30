import { test } from "node:test"
import assert from "node:assert/strict"
import { assembleSchema, choice, defineSettings, hidden, setting, toggle } from "@/platform/settings/declare"
import { getSettingDef, SETTING_PATHS } from "@/features/settings"
import { CUSTOM_ROWS } from "@/features/settingsPanel/customRows"
import { planPanel, shownSettings, unlistedSettings, type PanelEntry } from "@/features/settingsPanel/plan"

// Checked by tsc, which fails if an expected error goes away; the calls themselves never run.
const typeChecks = () => {
	const ok = defineSettings("general", {
		a: toggle({ default: true, label: "A", panel: { page: "general", order: 1 } }),
		b: toggle({
			default: true,
			label: "B",
			requires: "!general.a",
			panel: { page: "general", order: 2 },
		}),
	})
	assembleSchema(ok)

	assembleSchema(
		// @ts-expect-error requires names a setting that is not declared
		defineSettings("general", {
			x: toggle({
				default: true,
				label: "X",
				requires: "general.nope",
				panel: { page: "general", order: 1 },
			}),
		}),
	)

	assembleSchema(
		// @ts-expect-error mode names a setting that is not declared
		defineSettings("general", {
			x: toggle({
				default: true,
				label: "X",
				mode: "general.nope",
				panel: { page: "general", order: 1 },
			}),
		}),
	)

	// @ts-expect-error requires must be a path, "!" and a path, or "none"
	toggle({ default: true, label: "X", requires: "true", panel: { page: "general", order: 1 } })

	choice({
		// @ts-expect-error the default is not one of the options
		default: "c",
		options: [
			["a", "A"],
			["b", "B"],
		],
		label: "C",
		panel: { page: "general", order: 1 },
	})

	// @ts-expect-error chat is a section of the General page, not the Profile page
	toggle({ default: true, label: "X", panel: { page: "profile", section: "chat", order: 1 } })

	// @ts-expect-error not a settings page
	toggle({ default: true, label: "X", panel: { page: "settings", order: 1 } })

	// @ts-expect-error not a group
	defineSettings("generl", {})

	// @ts-expect-error not one of its validValues
	setting({ default: "x", validValues: ["a", "b"] })

	// @ts-expect-error not one of its validValues
	hidden({ default: "x", validValues: ["a", "b"] })

	// @ts-expect-error a toggle's default is a boolean
	toggle({ default: "yes", label: "X", panel: { page: "general", order: 1 } })
}

test("declaration types compile (checked by tsc)", () => {
	assert.equal(typeof typeChecks, "function")
})

test("assembling refuses a setting declared twice", () => {
	const one = defineSettings("general", { a: setting({ default: true }) })
	assert.throws(() => assembleSchema(one, one))
})

const plan = planPanel()
const entries = plan.flatMap((page) => page.sections.flatMap((section) => section.entries))
const settingEntries = entries.filter(
	(entry): entry is Exclude<PanelEntry, { kind: "custom" }> => entry.kind !== "custom",
)

test("every visible setting shows in the panel exactly once", () => {
	const counts = new Map<string, number>()
	const all = [...shownSettings(plan).map((item) => item.path), ...unlistedSettings(plan)]

	for (const path of all) {
		counts.set(path, (counts.get(path) ?? 0) + 1)
	}

	const wrong = SETTING_PATHS.filter((path) => {
		const count = counts.get(path) ?? 0
		return getSettingDef(path)?.hidden ? count > 1 : count !== 1
	}).map((path) => `${path} (${counts.get(path) ?? 0})`)

	assert.deepEqual(wrong, [])
})

test("only the known settings fall under Unlisted Settings", () => {
	// New settings need a row or a custom row that owns them, or hidden, rather than ending up here.
	assert.deepEqual(unlistedSettings(plan), ["profile.checkSpeed"])
})

test("every row and custom row names declared settings", () => {
	const named = [
		...settingEntries.flatMap((entry) => [
			entry.path,
			...(entry.requires ? [entry.requires.path] : []),
			...(entry.kind === "toggle" && entry.row.mode ? [entry.row.mode] : []),
		]),
		...Object.values(CUSTOM_ROWS).flatMap((custom) => ("owns" in custom ? custom.owns : [])),
	]

	assert.deepEqual(
		named.filter((path) => !getSettingDef(path)),
		[],
	)
})

test("every custom row is placed once and rows in a section have distinct orders", () => {
	const customs = entries.flatMap((entry) => (entry.kind === "custom" ? [entry.id] : []))
	assert.deepEqual(customs.toSorted(), Object.keys(CUSTOM_ROWS).toSorted())

	const clashes: string[] = []
	const orderOf = (entry: PanelEntry) =>
		entry.kind === "custom"
			? CUSTOM_ROWS[entry.id].panel.order
			: (entry.row.panel as { order: number }).order

	for (const page of plan) {
		for (const section of page.sections) {
			const orders = section.entries.map(orderOf)
			if (new Set(orders).size !== orders.length) {
				clashes.push(`${page.name}/${section.name}`)
			}
		}
	}

	assert.deepEqual(clashes, [])
})

test("requirements follow the group's master switch unless told otherwise", () => {
	const requiresOf = (path: string) => settingEntries.find((entry) => entry.path === path)?.requires

	assert.deepEqual(requiresOf("profile.classicLayout"), { path: "profile.enabled", inverted: false })
	assert.equal(requiresOf("profile.instantJoin"), null)
	assert.deepEqual(requiresOf("general.smallChatButton"), { path: "general.hideChat", inverted: true })
	assert.deepEqual(requiresOf("gamedetails.yourPlaytime"), { path: "profile.lastSeen", inverted: false })
	assert.equal(requiresOf("general.hideSponsored"), null)
})

test("pages with a master switch", () => {
	assert.deepEqual(
		plan.filter((page) => page.master).map((page) => `${page.name}:${page.master!.path}`),
		[
			"navigation:navigation.enabled",
			"profile:profile.enabled",
			"gamedetails:gamedetails.enabled",
			"itemdetails:itemdetails.enabled",
			"avatar:avatar.enabled",
			"inventory:inventory.enabled",
			"catalog:catalog.enabled",
			"messages:messages.enabled",
			"groups:groups.enabled",
			"create:create.enabled",
		],
	)
})
