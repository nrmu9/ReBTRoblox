"use strict"

// Project lint rules, loaded by oxlint as a JS plugin.

const READ_METHODS = new Set(["GET", "HEAD"])

// Take a method in their second argument.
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

module.exports = {
	meta: { name: "btr" },
	rules: { "no-raw-write": noRawWrite },
}
