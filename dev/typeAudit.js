"use strict"

// Fails when anything in src/ is typed any, or when it has more casts or non-null assertions than
// dev/typeAudit.baseline.json allows. --update lowers the baseline after a cleanup. --list prints each any.

const fs = require("node:fs")
const path = require("node:path")

const ROOT = path.join(__dirname, "..")
const BASELINE_FILE = path.join(__dirname, "typeAudit.baseline.json")

/** Counts that may only go down. */
const RATCHETED = ["asCast", "asUnknownAs", "nonNull"]

/** Problems with counts against the baseline, or none. */
const compare = (counts, baseline) => {
	const problems = []

	if (counts.anyBindings || counts.anyExpressions) {
		problems.push(
			`${counts.anyBindings} bindings and ${counts.anyExpressions} expressions are typed any. Run with --list to see them.`,
		)
	}

	for (const key of RATCHETED) {
		if (counts[key] > (baseline[key] ?? 0)) {
			problems.push(`${key} went up from ${baseline[key] ?? 0} to ${counts[key]}`)
		}
	}

	return problems
}

/** The baseline after --update: each count kept or lowered, never raised. */
const lowered = (counts, baseline) =>
	Object.fromEntries(RATCHETED.map((key) => [key, Math.min(counts[key], baseline[key] ?? counts[key])]))

const audit = () => {
	const { API, TypeFlags } = require("typescript/unstable/sync")
	const { SyntaxKind } = require("typescript/unstable/ast")

	const api = new API({ cwd: ROOT })

	try {
		const [project] = api.updateSnapshot({ openProject: "tsconfig.json" }).getProjects()
		const { program, checker } = project
		const counts = { asCast: 0, asUnknownAs: 0, nonNull: 0, anyBindings: 0, anyExpressions: 0 }
		const sites = []

		const isCast = (node) =>
			(node.kind === SyntaxKind.AsExpression || node.kind === SyntaxKind.TypeAssertionExpression) &&
			!(node.type.kind === SyntaxKind.TypeReference && node.type.typeName?.text === "const")

		const isBinding = (node) =>
			node.kind === SyntaxKind.Identifier &&
			(node.parent?.kind === SyntaxKind.VariableDeclaration ||
				node.parent?.kind === SyntaxKind.Parameter ||
				node.parent?.kind === SyntaxKind.BindingElement) &&
			node.parent.name === node

		const isExpression = (node) =>
			node.kind === SyntaxKind.CallExpression ||
			node.kind === SyntaxKind.PropertyAccessExpression ||
			node.kind === SyntaxKind.ElementAccessExpression

		const files = program
			.getSourceFileNames()
			.filter((name) => /[\\/]src[\\/]/.test(name) && !name.endsWith(".d.ts"))

		for (const name of files) {
			const file = program.getSourceFile(name)
			const where = path.relative(ROOT, name).replaceAll("\\", "/")
			const typed = []

			const visit = (node) => {
				if (isCast(node)) {
					counts.asCast++

					if (
						node.expression.kind === SyntaxKind.AsExpression &&
						node.expression.type.kind === SyntaxKind.UnknownKeyword
					) {
						counts.asUnknownAs++
					}
				}

				if (node.kind === SyntaxKind.NonNullExpression) {
					counts.nonNull++
				}

				if (isBinding(node) || isExpression(node)) {
					typed.push(node)
				}

				node.forEachChild(visit)
			}

			visit(file)

			if (!typed.length) {
				continue
			}

			checker.getTypeAtLocation(typed).forEach((type, i) => {
				if (!type || !(type.flags & TypeFlags.Any)) {
					return
				}

				const node = typed[i]
				counts[isBinding(node) ? "anyBindings" : "anyExpressions"]++

				const line = file.text.slice(0, node.pos).split("\n").length
				sites.push(`${where}:${line} ${file.text.slice(node.pos, node.end).trim().slice(0, 80)}`)
			})
		}

		return { counts, sites }
	} finally {
		api.close()
	}
}

const main = () => {
	const { counts, sites } = audit()
	const baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, "utf8"))

	console.log(JSON.stringify(counts))

	if (process.argv.includes("--list")) {
		console.log(sites.join("\n"))
	}

	if (process.argv.includes("--update")) {
		fs.writeFileSync(BASELINE_FILE, JSON.stringify(lowered(counts, baseline), null, "\t") + "\n")
	}

	const problems = compare(counts, baseline)

	for (const problem of problems) {
		console.error(`::error::${problem}`)
	}

	if (problems.length) {
		process.exit(1)
	}

	const lower = RATCHETED.filter((key) => counts[key] < baseline[key])

	if (lower.length && !process.argv.includes("--update")) {
		console.log(
			`${lower.join(", ")} went down. Run npm run typecheck:audit -- --update to keep it there.`,
		)
	}
}

if (require.main === module) {
	main()
}

module.exports = { compare, lowered }
