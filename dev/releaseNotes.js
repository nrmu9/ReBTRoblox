"use strict"

// GitHub's generated part needs gh signed in, or GH_TOKEN in CI.

const { execFileSync } = require("node:child_process")
const path = require("node:path")

const ROOT = path.join(__dirname, "..")

// Without the version, which the stores only show once their review passes.
const STORES = [
	[
		"Add to Firefox",
		"https://addons.mozilla.org/en-US/firefox/addon/rebtroblox/",
		"https://img.shields.io/badge/Add_to_Firefox-FF7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white",
	],
	[
		"Add to Chrome",
		"https://chromewebstore.google.com/detail/rebtroblox-continuing-the/dplimibgmlomamaljcclnjgcolbijcad",
		"https://img.shields.io/badge/Add_to_Chrome-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white",
	],
]

const GROUPS = [
	["feat", "Features"],
	["fix", "Fixes"],
	["perf", "Performance"],
]

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim()

const tag = process.argv[2] || `v${require(path.join(ROOT, "package.json")).version}`

let previous = null
try {
	previous = git("describe", "--tags", "--abbrev=0", `${tag}^`)
} catch {}

const repo =
	process.env.GITHUB_REPOSITORY ||
	git("remote", "get-url", "origin")
		.replace(/^.*github\.com[:/]/, "")
		.replace(/\.git$/, "")

const commits = git(
	"log",
	previous ? `${previous}..${tag}` : tag,
	"--no-merges",
	"--reverse",
	"--format=%H%x1f%s",
)
	.split("\n")
	.filter(Boolean)
	.map((line) => {
		const [sha, subject] = line.split("\x1f")
		const match = subject.match(/^(\w+)(?:\(([^)]*)\))?!?: (.+)$/)
		return { sha, type: match?.[1], scope: match?.[2], text: match?.[3] ?? subject }
	})

const out = [
	// One line, as GitHub turns a release's line breaks into breaks and would stack the badges.
	STORES.map(([alt, href, src]) => `<a href="${href}"><img src="${src}" alt="${alt}"></a>`).join(" "),
	"",
]

for (const [type, label] of GROUPS) {
	const items = commits.filter((commit) => commit.type === type && commit.scope !== "dev")

	if (items.length) {
		out.push(`## ${label}`, "")

		for (const { sha, scope, text } of items) {
			const link = `[\`${sha.slice(0, 7)}\`](https://github.com/${repo}/commit/${sha})`
			out.push(`* ${scope ? `**${scope}:** ` : ""}${text} (${link})`)
		}

		out.push("")
	}
}

let generated = previous ? `**Full Changelog**: https://github.com/${repo}/compare/${previous}...${tag}` : ""

try {
	generated = execFileSync(
		"gh",
		[
			"api",
			"-X",
			"POST",
			`repos/${repo}/releases/generate-notes`,
			"-f",
			`tag_name=${tag}`,
			...(previous ? ["-f", `previous_tag_name=${previous}`] : []),
			"--jq",
			".body",
		],
		{ cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
	).trim()
} catch {}

out.push(generated, "")
process.stdout.write(out.join("\n"))
