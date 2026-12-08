"use strict"

// Pulls the Roblox selectors out of src so they can be checked against live pages.

const fs = require("node:fs")
const path = require("node:path")

// Selector first: watch(".sel", fn), waitFor(".sel"), el.querySelector(".sel").
const CALLS = ["watch", "waitFor", "querySelectorAll", "querySelector"]
// Root first: find(root, ".sel"), req(root, ".sel"), findAll(root, ".sel").
const ROOTED = ["findAll", "find", "req"]

// " ' and backtick, from char codes so the backtick can't end a template literal here.
const QCH = String.fromCharCode(34, 39, 96)
const Q = "[" + QCH + "]"
const NOT_Q = "[^" + QCH + "]"
const QUOTED = String.raw`(${Q})((?:(?!\1)[^\\])*)\1`
// One argument, with at most one level of nested parentheses: req(box, ".a").
const ARG = String.raw`(?:[^,()]|\([^()]*\))+`

const CALL_RE = new RegExp(String.raw`(?<![\w$])(?:${CALLS.join("|")})(?:<[^>]*>)?\(\s*${QUOTED}`, "g")
const ROOTED_RE = new RegExp(
	String.raw`(?<![\w$.])(?:${ROOTED.join("|")})(?:<[^>]*>)?\(${ARG},\s*${QUOTED}`,
	"g",
)
// Delegated handlers put the selector third: on(root, "click", ".sel", fn)
const ON_RE = new RegExp(String.raw`(?<![\w$.])on\(${ARG},\s*${Q}${NOT_Q}+${Q}\s*,\s*${QUOTED}`, "g")

const walk = (dir) =>
	fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
		const full = path.join(dir, e.name)
		return e.isDirectory() ? walk(full) : [full]
	})

const isOurs = (sel) => /(^|[\s,>+~])[.#]btr[-_]/i.test(sel) || /\bbtr-/i.test(sel)
const isDynamic = (sel) => sel.includes("${")

const found = new Map()
const HELPERS = ["dom", "platform", "runtime", "util"]

for (const file of walk("src")) {
	// These define the helpers rather than calling them with real selectors.
	if (!file.endsWith(".ts") || HELPERS.some((dir) => file.startsWith(path.join("src", dir) + path.sep))) {
		continue
	}

	// Comments are blanked to keep line numbers. Angular's $watch takes an expression, not a selector.
	const blank = (m) => " ".repeat(m.length)
	const src = fs
		.readFileSync(file, "utf8")
		.replace(/\/\*[^]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
		.replace(/\/\/[^\n]*/g, blank)
		.replace(/\$scope\s*\.\s*\$watch/g, "$scope.__ngwatch")
	const rel = file.split(path.sep).join("/").replace("src/", "")

	for (const re of [CALL_RE, ROOTED_RE, ON_RE]) {
		re.lastIndex = 0
		let m
		while ((m = re.exec(src))) {
			const sel = m[2].trim()
			if (!sel || isOurs(sel) || isDynamic(sel)) {
				continue
			}
			if (!/[.#[]/.test(sel)) {
				continue
			}

			const line = src.slice(0, m.index).split("\n").length
			if (!found.has(sel)) {
				found.set(sel, [])
			}
			found.get(sel).push(rel + ":" + line)
		}
	}
}

const out = [...found.entries()]
	.map(([selector, sites]) => ({ selector, sites }))
	.toSorted((a, b) => a.sites[0].localeCompare(b.sites[0]))

const files = new Set(out.flatMap((o) => o.sites.map((s) => s.split(":")[0])))

fs.writeFileSync(process.argv[2] || "selectors.json", JSON.stringify(out, null, "\t") + "\n")
console.log(`extracted ${out.length} distinct Roblox selectors from ${files.size} files`)
