"use strict"

// The part of the source map format the build needs to shift columns and decodeStack needs to look lines up.

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
const VALUES = new Map([...CHARS].map((char, index) => [char, index]))

const decodeSegment = (text) => {
	const values = []
	let value = 0
	let shift = 0

	for (const char of text) {
		const digit = VALUES.get(char)

		if (digit === undefined) {
			throw new Error(`bad source map character ${char}`)
		}

		value += (digit & 31) << shift

		if (digit & 32) {
			shift += 5
		} else {
			values.push(value & 1 ? -(value >>> 1) : value >>> 1)
			value = 0
			shift = 0
		}
	}

	return values
}

const encodeValue = (value) => {
	let rest = value < 0 ? (-value << 1) | 1 : value << 1
	let out = ""

	do {
		const digit = rest & 31
		rest >>>= 5
		out += CHARS[rest ? digit | 32 : digit]
	} while (rest)

	return out
}

/** Per generated line, its segments with absolute [column, source, line, column, name?]. */
const decodeMappings = (mappings) => {
	const state = [0, 0, 0, 0]

	return mappings.split(";").map((line) => {
		state[0] = 0

		return line
			.split(",")
			.filter(Boolean)
			.map((text) => {
				const values = decodeSegment(text)
				const segment = values.map((value, index) => (state[index] = (state[index] ?? 0) + value))
				return segment
			})
	})
}

const encodeMappings = (lines) => {
	const state = [0, 0, 0, 0, 0]

	return lines
		.map((segments) => {
			state[0] = 0

			return segments
				.map((segment) =>
					segment
						.map((value, index) => {
							const delta = value - state[index]
							state[index] = value
							return encodeValue(delta)
						})
						.join(""),
				)
				.join(",")
		})
		.join(";")
}

/** Moves generated columns after each edit ({ line, column, delta }) made to the output text. */
const shiftColumns = (map, edits) => {
	if (!edits.length) {
		return map
	}

	const lines = decodeMappings(map.mappings)

	for (const [index, segments] of lines.entries()) {
		const onLine = edits.filter((edit) => edit.line === index)

		for (const segment of segments) {
			segment[0] += onLine.reduce((sum, edit) => (edit.column < segment[0] ? sum + edit.delta : sum), 0)
		}
	}

	return { ...map, mappings: encodeMappings(lines) }
}

/** The original position of a generated one (line from 1, column from 0), or null. */
const lookup = (lines, map, line, column) => {
	const segments = lines[line - 1]
	let found = null

	for (const segment of segments ?? []) {
		if (segment[0] > column) {
			break
		}

		if (segment.length >= 4) {
			found = segment
		}
	}

	return found
		? {
				source: map.sources[found[1]],
				line: found[2] + 1,
				column: found[3],
				name: found.length > 4 ? map.names[found[4]] : null,
			}
		: null
}

module.exports = { decodeMappings, encodeMappings, shiftColumns, lookup }
