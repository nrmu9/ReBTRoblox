const KEYWORDS = new Set([
	"and",
	"break",
	"continue",
	"do",
	"else",
	"elseif",
	"end",
	"false",
	"for",
	"function",
	"if",
	"in",
	"local",
	"nil",
	"not",
	"or",
	"repeat",
	"return",
	"then",
	"true",
	"until",
	"while",
])

const isIdentifier = (name: string) => /^[A-Za-z_]\w*$/.test(name) && !KEYWORDS.has(name)

const quote = (name: string) => {
	let out = ""

	for (const char of name) {
		const code = char.charCodeAt(0)
		out += char === "\\" || char === '"' ? `\\${char}` : code < 32 || code === 127 ? `\\${code}` : char
	}

	return `"${out}"`
}

/** An instance's path from the model's root as Luau indexes it: `Model.Handle["Hat Attachment"]`. */
export const luauPath = (names: readonly string[]): string =>
	names
		.map((name, index) => (index === 0 ? name : isIdentifier(name) ? `.${name}` : `[${quote(name)}]`))
		.join("")
