"use strict"

// Lists css/ selectors and --color- tokens that nothing in src or the recorded pages uses.
// node dev/cssHealth.js [--recordings=<dir>] [--strict]

const fs = require("node:fs")
const path = require("node:path")

const ROOT = path.join(__dirname, "..")
const args = process.argv.slice(2)
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3)
const RECORDINGS = path.resolve(option("recordings") ?? path.join(ROOT, "test/e2e/.recordings/bodies"))
const STRICT = args.includes("--strict")

const walk = (dir) =>
	fs.existsSync(dir)
		? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
				const full = path.join(dir, e.name)
				return e.isDirectory() ? walk(full) : [full]
			})
		: []

const parseCss = (text) => {
	const clean = text
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, "url()")
		.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')

	const preludes = []
	const declarations = []
	let start = 0

	for (let i = 0; i < clean.length; i++) {
		const ch = clean[i]

		if (ch === "{") {
			preludes.push(clean.slice(start, i).trim())
			start = i + 1
		} else if (ch === "}" || ch === ";") {
			declarations.push(clean.slice(start, i))
			start = i + 1
		}
	}

	const selectors = preludes.filter((prelude) => prelude && !prelude.startsWith("@"))
	return { selectors, declarations: declarations.join(";") }
}

const NAME = String.raw`-?[_a-zA-Z](?:[\w-]|\\.)*`
const unescape = (name) => name.replace(/\\(.)/g, "$1")
const names = (selectors, sigil) => {
	const re = new RegExp(String.raw`(?<![\w\\-])` + `\\${sigil}(${NAME})`, "g")
	return new Set(selectors.flatMap((sel) => [...sel.matchAll(re)].map((m) => unescape(m[1]))))
}

const cssFiles = walk(path.join(ROOT, "css")).filter((file) => file.endsWith(".css"))
const sheets = cssFiles.map((file) =>
	Object.assign(parseCss(fs.readFileSync(file, "utf8")), { file: path.relative(ROOT, file) }),
)

const srcText = walk(path.join(ROOT, "src"))
	.filter((file) => /\.(ts|tsx|js|json|html)$/.test(file))
	.map((file) => fs.readFileSync(file, "utf8"))
	.join("\n")

const recordingFiles = walk(RECORDINGS)
const recordingText = recordingFiles.map((file) => fs.readFileSync(file, "latin1")).join("\n")

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const mentioned = (text, name) => new RegExp(String.raw`(?<![\w-])${escapeRe(name)}(?![\w-])`).test(text)

// Classes built from a prefix like `btr-label-${color}`. The rest has to be a string or key in src.
const dynamicPrefixes = [
	...new Set(
		[
			...srcText.matchAll(/([a-z][\w-]*-)(?:\$\{|["'`]\s*\+)/g),
			// A prefix kept in a constant, like NODE_CLASS = "btr-nav-node-".
			...srcText.matchAll(/=\s*["'`](btr-[\w-]*-)["'`]/g),
		]
			.map((m) => m[1])
			.filter((p) => p !== "btr-"),
	),
]
const isLiteral = (rest) =>
	new RegExp(String.raw`["'${"`"}!]${escapeRe(rest)}["'${"`"}]|(?<![\w-])${escapeRe(rest)}\s*:`).test(
		srcText,
	)
const createdBySrc = (name) =>
	mentioned(srcText, name) ||
	dynamicPrefixes.some(
		(prefix) =>
			name.startsWith(prefix) && name.length > prefix.length && isLiteral(name.slice(prefix.length)),
	)

const report = {}
const add = (kind, name, file) =>
	(report[kind] ??= new Map()).get(name)?.add(file) ?? report[kind].set(name, new Set([file]))

for (const { file, selectors, declarations } of sheets) {
	for (const name of names(selectors, ".")) {
		if (name.startsWith("btr-") || name.startsWith("btr_")) {
			if (!createdBySrc(name)) {
				add("btr- classes nothing in src creates", name, file)
			}
		} else if (!createdBySrc(name) && recordingFiles.length && !recordingText.includes(name)) {
			add("Roblox classes in no recorded page", name, file)
		}
	}

	for (const name of names(selectors, "#")) {
		if (!mentioned(srcText, name) && recordingFiles.length && !recordingText.includes(name)) {
			add("ids in no recorded page or src", name, file)
		}
	}

	for (const [, name] of declarations.matchAll(/var\(\s*(--color-[\w-]+)/g)) {
		if (
			recordingFiles.length &&
			!recordingText.includes(`${name}:`) &&
			!recordingText.includes(`${name} :`)
		) {
			add("--color- tokens Roblox never defines", name, file)
		}
	}
}

if (!recordingFiles.length) {
	console.log(`No recordings in ${path.relative(ROOT, RECORDINGS)}; only btr- classes were checked.\n`)
}

let total = 0
for (const [kind, found] of Object.entries(report)) {
	console.log(`${kind} (${found.size}):`)
	for (const [name, files] of [...found].toSorted(([a], [b]) => a.localeCompare(b))) {
		console.log(`  ${name}  ${[...files].join(", ")}`)
	}
	console.log()
	total += found.size
}

console.log(
	total
		? `${total} to look at. Recordings miss some pages, so check before deleting.`
		: "Nothing unused found.",
)
process.exitCode = STRICT && total ? 1 : 0
