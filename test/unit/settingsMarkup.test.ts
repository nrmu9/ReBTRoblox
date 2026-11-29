import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { SETTINGS } from "@/feat/settings"

const markup = readFileSync(resolve("src/feat/settingsPanel/markup.ts"), "utf8")

const attr = (attrs: string, name: string) => attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null

const join = (group: string, path: string) => (!group || path.includes(".") ? path : `${group}.${path}`)

const exists = (path: string) => SETTINGS.hasSetting(path)

/** Every path and require the panel names, with the page path it is relative to. */
const references = () => {
	const found: Array<{ path: string; from: string }> = []
	let group = ""

	for (const match of markup.matchAll(/<(\/?page|toggle|choice)\b([^>]*)>/g)) {
		const [, tag, attrs] = match

		if (tag === "/page") {
			group = ""
		} else if (tag === "page") {
			group = attr(attrs, "path") ?? ""

			if (/\stoggle(\s|$)/.test(attrs)) {
				found.push({ path: join(group, "enabled"), from: `page path="${group}" toggle` })
			}
		} else {
			const path = attr(attrs, "path")
			const required = attr(attrs, "require")
			const mode = attr(attrs, "mode")

			// Taken as a full path, never relative to the page.
			if (mode) {
				found.push({ path: mode, from: `${tag} mode="${mode}"` })
			}

			if (path) {
				found.push({ path: join(group, path.replace(/^!/, "")), from: `${tag} path="${path}"` })
			}

			if (required && required !== "true" && required !== "false") {
				found.push({
					path: join(group, required.replace(/^!/, "")),
					from: `${tag} require="${required}"`,
				})
			}
		}
	}

	return found
}

test("the settings panel only names settings that exist", () => {
	const refs = references()
	assert.ok(refs.length > 100, `only ${refs.length} found, the markup parsing is off`)

	const missing = refs.filter((ref) => !exists(ref.path)).map((ref) => `${ref.path} (${ref.from})`)
	assert.deepEqual(missing, [])
})
