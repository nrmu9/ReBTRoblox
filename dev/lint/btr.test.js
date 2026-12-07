"use strict"

// Lints dev/lint/fixtures with only the btr/* rules and compares the reports with its expect: markers.

const { spawnSync } = require("node:child_process")
const fs = require("node:fs")
const path = require("node:path")

const ROOT = path.join(__dirname, "..", "..")
const FIXTURES = path.join(__dirname, "fixtures")
const OXLINT = path.join(ROOT, "node_modules", "oxlint", "bin", "oxlint")

const expected = new Set()

for (const file of fs.readdirSync(FIXTURES).filter((name) => name.endsWith(".ts"))) {
	const lines = fs.readFileSync(path.join(FIXTURES, file), "utf8").split(/\r?\n/)

	lines.forEach((line, index) => {
		const marker = line.match(/\/\/ expect: (.+)$/)

		for (const rule of marker ? marker[1].trim().split(/\s+/) : []) {
			expected.add(`${file}:${index + 1} btr/${rule}`)
		}
	})
}

const result = spawnSync(
	process.execPath,
	[OXLINT, "-c", path.join(__dirname, "fixtures.oxlintrc.json"), "-f", "json", FIXTURES],
	{ cwd: ROOT, encoding: "utf8" },
)
const report = JSON.parse(result.stdout)
const actual = new Set(
	report.diagnostics.map(
		(d) =>
			`${path.basename(d.filename)}:${d.labels[0].span.line} ${d.code.replace(/^btr\(([^)]+)\)$/, "btr/$1")}`,
	),
)

const missed = [...expected].filter((entry) => !actual.has(entry))
const extra = [...actual].filter((entry) => !expected.has(entry))
const rules = new Set([...expected].map((entry) => entry.split(" ")[1]))
const all = Object.keys(require("./btr").rules).map((rule) => `btr/${rule}`)
const untested = all.filter((rule) => !rules.has(rule))

for (const entry of missed) {
	console.log(`FAIL not reported: ${entry}`)
}
for (const entry of extra) {
	console.log(`FAIL unexpected: ${entry}`)
}
for (const rule of untested) {
	console.log(`FAIL no fixture for ${rule}`)
}

const failed = missed.length + extra.length + untested.length
console.log(
	failed ? `\n${failed} failing` : `${expected.size} reports as expected, all ${all.length} rules covered`,
)
process.exit(failed ? 1 : 0)
