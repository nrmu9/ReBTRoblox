"use strict"

// Turns a stack from the error log into source file:line with the release source maps the build
// keeps beside its output. Takes a copied report or a bare stack.
//
//   node dev/decodeStack.js [file] [--maps=<dir>] [--version=4.7.4] [--target=chrome|firefox]
//
// Reads the file or stdin. Without --maps it looks in sourcemaps/<version>/<target>/, which
// `npm run package` writes. The version and browser come from the report's first line when it has one.

const fs = require("node:fs")
const path = require("node:path")
const { decodeMappings, lookup } = require("./sourcemap")

const ROOT = path.join(__dirname, "..")

const args = process.argv.slice(2)
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1]
const file = args.find((arg) => !arg.startsWith("--"))

const text = fs.readFileSync(file ?? 0, "utf8")

// "ReBTRoblox 4.7.4 · Mozilla/5.0 ..." heads a copied report.
const header = /ReBTRoblox (\d+\.\d+\.\d+\S*) · (.*)/.exec(text)
const version =
	option("version") ??
	header?.[1] ??
	JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version
const firefox = /Firefox\//.test(header?.[2] ?? "") || /moz-extension:\/\/|^\S*@\S+:\d+:\d+$/m.test(text)
const target = option("target") ?? (firefox ? "firefox" : "chrome")
const mapsDir = path.resolve(ROOT, option("maps") ?? path.join("sourcemaps", version, target))

// The log writes ext/ in place of the extension's address, which would identify the install.
const LOCATION = /(?:(?:chrome|moz)-extension:\/\/[^/\s)]+\/|\bext\/)(js\/[^\s():]+?\.js):(\d+):(\d+)/g

const maps = new Map()

const mapFor = (script) => {
	if (!maps.has(script)) {
		const mapPath = path.join(mapsDir, `${script}.map`)
		const map = fs.existsSync(mapPath) ? JSON.parse(fs.readFileSync(mapPath, "utf8")) : null
		maps.set(script, map && { map, lines: decodeMappings(map.mappings) })
	}

	return maps.get(script)
}

let found = 0
let missing = 0

const decoded = text.replace(LOCATION, (whole, script, line, column) => {
	const entry = mapFor(script)
	// Stack columns count from 1, source map columns from 0.
	const original = entry && lookup(entry.lines, entry.map, Number(line), Number(column) - 1)

	if (!original) {
		missing++
		return whole
	}

	found++
	const name = original.name ? ` ${original.name}` : ""
	return `${original.source}:${original.line}:${original.column + 1}${name} [${script}]`
})

if (!fs.existsSync(mapsDir)) {
	console.error(
		`No source maps in ${path.relative(ROOT, mapsDir)}. Build that release (git checkout v${version}, npm run package) or pass --maps=<dir>.`,
	)
	process.exitCode = 1
}

process.stdout.write(decoded.endsWith("\n") ? decoded : `${decoded}\n`)

if (missing) {
	console.error(`${missing} location(s) not found in ${path.relative(ROOT, mapsDir)}, ${found} decoded`)
}
