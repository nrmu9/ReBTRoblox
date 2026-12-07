import { test } from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { EAGER_HOOKS } from "@/pageWorld/eagerHooks"
import { APPLIES_LIVE, READ_LIVE } from "@/features/settingsPanel/liveSettings"

// Read from the source, since most features can't be loaded outside a browser.

interface FoundFeature {
	id: string
	settings: string[]
	live: boolean
}

const files = (dir: string): string[] =>
	readdirSync(dir, { recursive: true })
		.filter((file) => file.endsWith(".ts"))
		.map((file) => `${dir}/${file}`)

/** The object literal starting at the brace, by counting braces outside strings. */
const literalAt = (source: string, start: number): string => {
	let depth = 0
	let quote: string | null = null

	for (let i = start; i < source.length; i++) {
		const char = source[i]

		if (quote) {
			if (char === "\\") {
				i++
			} else if (char === quote) {
				quote = null
			}
		} else if (char === '"' || char === "'" || char === "`") {
			quote = char
		} else if (char === "{") {
			depth++
		} else if (char === "}" && --depth === 0) {
			return source.slice(start, i + 1)
		}
	}

	return source.slice(start)
}

const eagerSettings = new Map(
	EAGER_HOOKS.map(([name, ...settings]) => [name as string, settings as string[]]),
)

const features: FoundFeature[] = files("src/features").flatMap((file) => {
	const source = readFileSync(file, "utf8")
	const found: FoundFeature[] = []

	for (const match of source.matchAll(/defineFeature\(\{/g)) {
		const body = literalAt(source, (match.index ?? 0) + "defineFeature(".length)
		const id = /\bid:\s*"([^"]+)"/.exec(body)?.[1] ?? "?"
		const listed = /\bsettings:\s*(?:"([^"]+)"|\[([^\]]*)\])/.exec(body)
		const eager = /\beager:\s*true/.test(body) ? /\bname:\s*"([^"]+)"/.exec(body)?.[1] : undefined
		const settings = eager
			? (eagerSettings.get(eager) ?? [])
			: listed?.[1]
				? [listed[1]]
				: [...(listed?.[2] ?? "").matchAll(/"([^"]+)"/g)].map((quoted) => quoted[1] ?? "")

		// A page world hook stays once put in, so turning its setting off can't take effect before a reload.
		found.push({ id, settings, live: !/\bpage:\s*\{/.test(body) && !/\blive:\s*false/.test(body) })
	}

	return found
})

const gatedBy = new Map<string, FoundFeature[]>()

for (const feature of features) {
	for (const path of feature.settings) {
		gatedBy.set(path, [...(gatedBy.get(path) ?? []), feature])
	}
}

test("the source reading finds the features", () => {
	assert.ok(features.length > 100)
	assert.deepEqual(
		features.find((feature) => feature.id === "markAllAsRead"),
		{ id: "markAllAsRead", settings: ["messages.enabled", "messages.markAllAsRead"], live: true },
	)
	assert.equal(features.find((feature) => feature.id === "settingsModal")?.live, false)
})

test("a setting applies without a reload exactly when every feature it gates is live", () => {
	const wrong: string[] = []

	for (const [path, gated] of gatedBy) {
		if (READ_LIVE.has(path)) {
			continue
		}

		const live = gated.every((feature) => feature.live)

		if (live !== APPLIES_LIVE.has(path)) {
			const stuck = gated.filter((feature) => !feature.live).map((feature) => feature.id)
			wrong.push(
				live ? `${path}: every feature is live` : `${path}: needs a reload for ${stuck.join(", ")}`,
			)
		}
	}

	assert.deepEqual(wrong, [])
})

test("settings read live without gating a feature really gate none", () => {
	// Its hook is in from the start with the default rate, and reads the rate again on each change.
	assert.deepEqual(
		[...READ_LIVE].filter((path) => gatedBy.has(path)),
		["general.robuxToUSDRate"],
	)
})
