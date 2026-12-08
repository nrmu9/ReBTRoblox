"use strict"

// Project lint rules, loaded by oxlint as a JS plugin.

const READ_METHODS = new Set(["GET", "HEAD"])

// Fetch helpers that take a method in their second argument.
const FETCHES = new Set(["fetch", "xsrfFetch"])
// Deprecated helpers that only ever POST outside the registry.
const RAW_POSTS = new Set(["postJson", "postWithXsrf"])

const calleeName = (callee) =>
	callee.type === "Identifier"
		? callee.name
		: callee.type === "MemberExpression" && !callee.computed
			? callee.property.name
			: null

const methodOf = (init) =>
	init?.type === "ObjectExpression"
		? init.properties.find(
				(prop) =>
					prop.type === "Property" &&
					!prop.computed &&
					(prop.key.name === "method" || prop.key.value === "method"),
			)
		: null

/** A fetch that writes goes through a registered endpoint in src/api, where the write guard sees it. */
const noRawWrite = {
	meta: {
		type: "problem",
		docs: { description: "Writes to Roblox must use a registered endpoint (src/api), not a raw fetch" },
		messages: {
			write: "A fetch with method {{method}} bypasses the api client and its write guard; register an endpoint with write: true in src/api/endpoints and call it through `api`.",
		},
	},
	create(context) {
		return {
			CallExpression(node) {
				const name = calleeName(node.callee)

				if (RAW_POSTS.has(name)) {
					context.report({ node, messageId: "write", data: { method: "POST" } })
					return
				}

				if (!FETCHES.has(name)) {
					return
				}

				const method = methodOf(node.arguments[1])

				if (!method) {
					return
				}

				const value = method.value
				const literal =
					value.type === "Literal" && typeof value.value === "string" ? value.value : null

				if (literal && READ_METHODS.has(literal.toUpperCase())) {
					return
				}

				context.report({ node, messageId: "write", data: { method: literal ?? "(computed)" } })
			},
		}
	},
}

const propName = (node) =>
	node?.type !== "MemberExpression"
		? null
		: node.computed
			? node.property.type === "Literal"
				? node.property.value
				: null
			: node.property.name

const unwrap = (node) =>
	node?.type === "ChainExpression" ||
	node?.type === "TSNonNullExpression" ||
	node?.type === "TSAsExpression"
		? unwrap(node.expression)
		: node

/** a.b.c as ["a", "b", "c"], or null for anything computed or called. */
const memberPath = (node) => {
	node = unwrap(node)

	if (node?.type === "Identifier") {
		return [node.name]
	}

	const name = propName(node)
	const object = name === null ? null : memberPath(node.object)
	return object && [...object, name]
}

const HTML_PROPS = new Set(["innerHTML", "outerHTML", "srcdoc"])
const HTML_CALLS = new Set(["insertAdjacentHTML", "createContextualFragment", "setHTMLUnsafe"])

/** Markup from strings: html`` in src/dom/html builds DOM without parsing values as markup. */
const noHtmlSink = {
	meta: {
		type: "problem",
		docs: { description: "No markup parsed from strings" },
		messages: {
			sink: "{{what}} parses a string as markup; build DOM with html`` from @/dom/html, or set textContent.",
		},
	},
	create(context) {
		return {
			AssignmentExpression(node) {
				const name = propName(node.left)

				if (HTML_PROPS.has(name)) {
					context.report({ node, messageId: "sink", data: { what: `Setting ${name}` } })
				}
			},
			CallExpression(node) {
				const name = propName(unwrap(node.callee))
				const path = memberPath(node.callee)
				const write = path?.length === 2 && path[0] === "document" && /^write(ln)?$/.test(path[1])

				if (HTML_CALLS.has(name) || write) {
					context.report({
						node,
						messageId: "sink",
						data: { what: `${write ? "document." : ""}${name}()` },
					})
				}
			},
		}
	},
}

const DOM_LIST_CALLS = new Set([
	"querySelectorAll",
	"getElementsByClassName",
	"getElementsByTagName",
	"getElementsByTagNameNS",
	"getElementsByName",
	"getClientRects",
])
const DOM_LIST_PROPS = new Set([
	"children",
	"childNodes",
	"classList",
	"relList",
	"attributes",
	"options",
	"selectedOptions",
	"elements",
	"rows",
	"cells",
	"tBodies",
	"files",
	"labels",
	"styleSheets",
	"cssRules",
])
const ITERATOR_CALLS = new Set(["keys", "values", "entries", "getAll"])
const DOM_ITERABLES = new Set(["URLSearchParams", "FormData", "Headers", "DOMTokenList"])

/** Firefox content scripts see DOM objects through Xray wrappers, whose iterators can't be iterated. */
const noDomSpread = {
	meta: {
		type: "problem",
		docs: { description: "No spreading or iterating DOM collections and iterators" },
		messages: {
			spread: "Spreading {{what}} throws in Firefox content scripts (Xray wrappers); use findAll() or toArray() from @/dom/query.",
			iterate:
				"Iterating {{what}} throws in Firefox content scripts (Xray wrappers); read it with forEach(), get() or toString().",
		},
	},
	create(context) {
		// Names bound to new URLSearchParams() and the like, file wide.
		const domObjects = new Set()

		const isDomObject = (node) => {
			node = unwrap(node)
			return (
				(node?.type === "Identifier" && domObjects.has(node.name)) ||
				(node?.type === "NewExpression" &&
					node.callee.type === "Identifier" &&
					DOM_ITERABLES.has(node.callee.name)) ||
				propName(node) === "searchParams"
			)
		}

		/** What the expression is, when it's a DOM collection (list) or a DOM iterator (iterator). */
		const classify = (node) => {
			node = unwrap(node)

			if (node?.type === "CallExpression") {
				const name = propName(unwrap(node.callee))

				if (DOM_LIST_CALLS.has(name)) {
					return { kind: "list", what: `${name}()` }
				}

				if (ITERATOR_CALLS.has(name) && isDomObject(unwrap(node.callee).object)) {
					return { kind: "iterator", what: `a DOM object's ${name}()` }
				}

				return null
			}

			const name = propName(node)
			return DOM_LIST_PROPS.has(name) ? { kind: "list", what: `.${name}` } : null
		}

		return {
			VariableDeclarator(node) {
				if (node.id.type === "Identifier" && isDomObject(node.init)) {
					domObjects.add(node.id.name)
				}
			},
			SpreadElement(node) {
				const found = classify(node.argument)

				if (found) {
					context.report({ node, messageId: "spread", data: { what: found.what } })
				}
			},
			ForOfStatement(node) {
				const found = classify(node.right)

				if (found?.kind === "iterator") {
					context.report({ node: node.right, messageId: "iterate", data: { what: found.what } })
				}
			},
			CallExpression(node) {
				const path = memberPath(node.callee)
				const found = path?.join(".") === "Array.from" ? classify(node.arguments[0]) : null

				if (found?.kind === "iterator") {
					context.report({ node, messageId: "iterate", data: { what: found.what } })
				}
			},
		}
	},
}

const FETCH_PATHS = new Set(["fetch", "window.fetch", "globalThis.fetch", "self.fetch"])

/** Network access goes through src/api, where the write guard, CSRF and retries are. */
const noRawFetch = {
	meta: {
		type: "problem",
		docs: { description: "fetch() only inside src/api (and the page world)" },
		messages: {
			fetch: "Use an endpoint from `api`, robloxFetch/robloxRequest, or fetchFile from @/api/files rather than fetch().",
		},
	},
	create(context) {
		return {
			CallExpression(node) {
				const path = memberPath(node.callee)

				if (path && FETCH_PATHS.has(path.join("."))) {
					context.report({ node, messageId: "fetch" })
				}
			},
		}
	},
}

const STORAGE_AREAS = new Set(["local", "sync", "session"])

/** One typed place reads and writes the extension's storage. */
const noRawStorage = {
	meta: {
		type: "problem",
		docs: { description: "chrome.storage areas only inside src/platform" },
		messages: {
			storage: "Use `storage` from @/platform/extensionStorage (typed keys) rather than {{what}}.",
		},
	},
	create(context) {
		return {
			MemberExpression(node) {
				const path = memberPath(node)

				if (
					path?.length === 3 &&
					(path[0] === "chrome" || path[0] === "browser") &&
					path[1] === "storage" &&
					STORAGE_AREAS.has(path[2])
				) {
					context.report({ node, messageId: "storage", data: { what: path.join(".") } })
				}
			},
		}
	},
}

const PROMISE_STATICS = new Set(["all", "allSettled", "any", "race"])

const isAsyncFunction = (node) =>
	(node?.type === "ArrowFunctionExpression" || node?.type === "FunctionExpression") && node.async

/**
 * A promise dropped on the floor: a call, as a whole statement, of an async function this file
 * declares, of fetch(), or of Promise.all and the like. Without types this sees only those.
 */
const noFloatingPromise = {
	meta: {
		type: "problem",
		docs: { description: "Promises are awaited, returned, or marked with void" },
		messages: {
			floating:
				"{{what}} returns a promise that nothing handles; await it, return it, or mark it with `void`.",
		},
	},
	create(context) {
		const asyncNames = new Set()
		const asyncMethods = new Set()
		const calls = []

		const note = (name, value) => {
			if (name && isAsyncFunction(value)) {
				asyncNames.add(name)
			}
		}

		return {
			FunctionDeclaration(node) {
				if (node.async && node.id) {
					asyncNames.add(node.id.name)
				}
			},
			VariableDeclarator(node) {
				note(node.id.type === "Identifier" ? node.id.name : null, node.init)
			},
			MethodDefinition(node) {
				if (node.value.async && !node.computed && node.key.type === "Identifier") {
					asyncMethods.add(node.key.name)
				}
			},
			PropertyDefinition(node) {
				if (isAsyncFunction(node.value) && !node.computed && node.key.type === "Identifier") {
					asyncMethods.add(node.key.name)
				}
			},
			ExpressionStatement(node) {
				const call = unwrap(node.expression)

				if (call?.type === "CallExpression") {
					calls.push(call)
				}
			},
			"Program:exit"() {
				for (const call of calls) {
					const callee = unwrap(call.callee)
					const path = memberPath(callee)
					let what = null

					if (callee.type === "Identifier" && asyncNames.has(callee.name)) {
						what = `${callee.name}()`
					} else if (
						callee.type === "MemberExpression" &&
						callee.object.type === "ThisExpression" &&
						asyncMethods.has(propName(callee))
					) {
						what = `this.${propName(callee)}()`
					} else if (path && FETCH_PATHS.has(path.join("."))) {
						what = "fetch()"
					} else if (path?.length === 2 && path[0] === "Promise" && PROMISE_STATICS.has(path[1])) {
						what = `Promise.${path[1]}()`
					}

					if (what) {
						context.report({ node: call, messageId: "floating", data: { what } })
					}
				}
			},
		}
	},
}

module.exports = {
	meta: { name: "btr" },
	rules: {
		"no-raw-write": noRawWrite,
		"no-html-sink": noHtmlSink,
		"no-dom-spread": noDomSpread,
		"no-raw-fetch": noRawFetch,
		"no-raw-storage": noRawStorage,
		"no-floating-promise": noFloatingPromise,
	},
}
