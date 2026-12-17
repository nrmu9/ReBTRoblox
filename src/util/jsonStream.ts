// Reads a large JSON object in pieces. JSON.parse on all of it would freeze the page meanwhile, and a content
// script can't start a worker on Roblox's pages.

const PIECE = 512 * 1024

const QUOTE = 0x22
const COMMA = 0x2c
const COLON = 0x3a
const BACKSLASH = 0x5c
const OPENERS = new Set([0x5b, 0x7b])
const CLOSERS = new Set([0x5d, 0x7d])

export interface LargeObjectOptions {
	/** Lists handed over a batch at a time, by key. An empty list gives one empty batch. */
	lists: Readonly<Record<string, (items: unknown[]) => void>>
	onProgress?: ((share: number) => void) | undefined
}

/** Every other value by key. Throws a SyntaxError for anything but a JSON object. */
export const readLargeObject = async (
	blob: Blob,
	{ lists, onProgress }: LargeObjectOptions,
): Promise<Record<string, unknown>> => {
	const decoder = new TextDecoder()
	let read = 0
	let text = ""
	let at = 0

	const more = async () => {
		if (read >= blob.size) {
			throw new SyntaxError("Unexpected end of JSON")
		}

		const bytes = await blob.slice(read, read + PIECE).arrayBuffer()
		read = Math.min(blob.size, read + PIECE)
		text = text.slice(at) + decoder.decode(bytes, { stream: read < blob.size })
		at = 0
		onProgress?.(read / blob.size)
	}

	const peek = async () => {
		for (;;) {
			for (; at < text.length; at++) {
				const char = text.charAt(at)

				if (char.trim()) {
					return char
				}
			}

			await more()
		}
	}

	const take = async (...expected: string[]) => {
		const char = await peek()

		if (!expected.includes(char)) {
			throw new SyntaxError(`Expected ${expected.join(" or ")}`)
		}

		at++
		return char
	}

	/**
	 * Walks from `at` to the closing bracket of what holds it. `onEnd` gets the offset of each separator in
	 * between and of that bracket, and stops the walk by returning true.
	 */
	const walk = async (onEnd: (offset: number, closes: boolean) => boolean, onWait?: () => number) => {
		let offset = 0
		let depth = 0
		let quoted = false

		for (;;) {
			if (at + offset >= text.length) {
				offset -= onWait?.() ?? 0
				await more()
				continue
			}

			const code = text.charCodeAt(at + offset)

			if (quoted) {
				if (code === BACKSLASH) {
					offset++
				} else if (code === QUOTE) {
					quoted = false
				}
			} else if (code === QUOTE) {
				quoted = true
			} else if (OPENERS.has(code)) {
				depth++
			} else if (depth && CLOSERS.has(code)) {
				depth--
			} else if (!depth && (code === COMMA || code === COLON || CLOSERS.has(code))) {
				if (onEnd(offset, CLOSERS.has(code))) {
					return
				}
			}

			offset++
		}
	}

	const value = async (): Promise<unknown> => {
		let found: unknown
		await peek()
		await walk((offset) => {
			found = JSON.parse(text.slice(at, at + offset))
			at += offset
			return true
		})
		return found
	}

	const list = async (onItems: (items: unknown[]) => void) => {
		await take("[")
		let ready = -1

		const hand = (end: number) => {
			const items: unknown = JSON.parse(`[${text.slice(at, at + end)}]`)

			if (Array.isArray(items)) {
				onItems(items)
			}

			at += end + 1
			ready = -1
			return end + 1
		}

		await walk(
			(offset, closes) => {
				if (closes) {
					hand(offset)
				} else {
					ready = offset
				}

				return closes
			},
			() => (ready >= 0 ? hand(ready) : 0),
		)
	}

	const rest = new Map<string, unknown>()
	await take("{")

	if ((await peek()) === "}") {
		at++
	} else {
		do {
			const key = await value()

			if (typeof key !== "string") {
				throw new SyntaxError("Expected a key")
			}

			await take(":")
			const onItems = Object.hasOwn(lists, key) ? lists[key] : undefined

			if (onItems && (await peek()) === "[") {
				await list(onItems)
			} else {
				rest.set(key, await value())
			}
		} while ((await take(",", "}")) === ",")
	}

	while (read < blob.size) {
		await more()
	}

	if (text.slice(at).trim()) {
		throw new SyntaxError("Unexpected text after the JSON")
	}

	return Object.fromEntries(rest)
}
