// @ts-check
"use strict"

// Checks which Firefox page errors are blamed on the extension though they name no file.

const assert = require("node:assert/strict")
const { isCrossWorldError } = require("./lib/context")

const OURS = [
	'Error: Permission denied to access property "then"',
	'Permission denied to access property "length"',
	"Error: Permission denied to access object",
	'Error: Permission denied to define accessor property "x"',
	"TypeError: can't access dead object",
	"Error: Not allowed to define cross-origin object as property on [Object] or [Array] XrayWrapper",
	"Error: Not allowed to define accessor property on [Object] or [Array] XrayWrapper",
	"Error: Not allowed to overwrite accessor property on [Object] or [Array] XrayWrapper",
	"Error: Not allowed to shadow non-own Xray-resolved property on [Object] or [Array] XrayWrapper",
	"Error: Accessing TypedArray data over Xrays is slow, and forbidden in order to encourage performant code.",
	// As puppeteer passes it on: the message, then the frames it was given, here none.
	'Error: Permission denied to access property "then"\n',
]

const THEIRS = [
	// A page reading another origin's frame, which Roblox's ads and embeds can do.
	'Error: Permission denied to access property "document" on cross-origin object',
	'SecurityError: Permission denied to access property "href" on cross-origin object',
	'TypeError: can\'t access property "then", x is undefined',
	"TypeError: Cannot read properties of null (reading 'then')",
	"ReferenceError: Roblox is not defined",
	"Error: Permission denied",
	"NotAllowedError: play() failed because the user didn't interact with the document first.",
]

for (const text of OURS) {
	assert.ok(isCrossWorldError(text), `should be the extension's: ${text}`)
}

for (const text of THEIRS) {
	assert.ok(!isCrossWorldError(text), `should be the page's: ${text}`)
}

console.log("e2e cross-world errors: all passing")
