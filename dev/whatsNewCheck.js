"use strict"

// Fails a release with feat commits but no What's New entry for its version. Fix-only releases only warn.

const { execFileSync } = require("node:child_process")
const fs = require("node:fs")
const path = require("node:path")

const ROOT = path.join(__dirname, "..")
const NOTES_FILE = "src/features/whatsNew/notes.ts"

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim()

const tag = process.argv[2] || `v${require(path.join(ROOT, "package.json")).version}`
const version = tag.replace(/^v/, "")

let previous = null
try {
	previous = git("describe", "--tags", "--abbrev=0", `${tag}^`)
} catch {}

const features = git("log", previous ? `${previous}..${tag}` : tag, "--no-merges", "--format=%s")
	.split("\n")
	.filter((subject) => /^feat(\([^)]*\))?!?: /.test(subject))

const notes = fs.readFileSync(path.join(ROOT, NOTES_FILE), "utf8")
const hasEntry = [...notes.matchAll(/version:\s*"([^"]+)"/g)].some((match) => match[1] === version)

if (hasEntry) {
	console.log(`${NOTES_FILE} has notes for ${version}`)
} else if (features.length) {
	console.error(
		`::error::${tag} has ${features.length} feat commit(s) since ${previous ?? "the start"} but ${NOTES_FILE} has no entry for ${version}`,
	)
	process.exit(1)
} else {
	console.log(`::warning::${NOTES_FILE} has no entry for ${version}; fine for a fix-only release`)
}
