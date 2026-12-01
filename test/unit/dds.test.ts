import { test } from "node:test"
import assert from "node:assert/strict"
import {
	type DdsFormat,
	decodeDds,
	flipBlocks,
	flipRows,
	looksPremultiplied,
	parseDds,
	premultiply,
} from "@/engine/Dds"

const header = (width: number, height: number, mips: number, format: string) => {
	const bytes = new Uint8Array(128)
	const view = new DataView(bytes.buffer)
	view.setUint32(0, 0x20534444, true)
	view.setUint32(4, 124, true)
	view.setUint32(12, height, true)
	view.setUint32(16, width, true)
	view.setUint32(28, mips, true)
	view.setUint32(76, 32, true)
	view.setUint32(80, 4, true)
	bytes.set(
		[...format].map((c) => c.charCodeAt(0)),
		84,
	)
	return bytes
}

const join = (...parts: Uint8Array[]) => {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
	let at = 0

	for (const part of parts) {
		out.set(part, at)
		at += part.length
	}

	return out.buffer
}

// Red (0xf800) and blue (0x001f), so the two thirds colours are easy to work out.
const RED = [0x00, 0xf8]
const BLUE = [0x1f, 0x00]

test("a DDS header gives the format and each mip level's blocks", () => {
	const image = parseDds(join(header(8, 4, 4, "DXT5"), new Uint8Array(16 * 2 + 16 + 16 + 16)))
	assert.ok(image)
	assert.equal(image.format, "DXT5")
	assert.deepEqual(
		image.levels.map((level) => [level.width, level.height, level.data.length]),
		[
			[8, 4, 32],
			[4, 2, 16],
			[2, 1, 16],
			[1, 1, 16],
		],
	)

	// A file cut short keeps the levels it has; no mip count still means one level.
	assert.equal(parseDds(join(header(8, 4, 4, "DXT5"), new Uint8Array(40)))?.levels.length, 1)
	assert.equal(parseDds(join(header(4, 4, 0, "DXT1"), new Uint8Array(8)))?.levels.length, 1)
	assert.equal(parseDds(join(header(4, 4, 1, "ATI2"), new Uint8Array(16))), null)
	assert.equal(parseDds(new Uint8Array(200).buffer), null)
})

test("DXT1 blocks: four colours, or three and a transparent black", () => {
	// Pixel i takes index i % 4.
	const indices = [0b11100100, 0b11100100, 0b11100100, 0b11100100]
	const four = decodeDds("DXT1", {
		data: new Uint8Array([...RED, ...BLUE, ...indices]),
		width: 4,
		height: 4,
	})
	assert.deepEqual(
		[...four.subarray(0, 16)],
		[255, 0, 0, 255, 0, 0, 255, 255, 170, 0, 85, 255, 85, 0, 170, 255],
	)

	const three = decodeDds("DXT1", {
		data: new Uint8Array([...BLUE, ...RED, ...indices]),
		width: 4,
		height: 4,
	})
	assert.deepEqual(
		[...three.subarray(0, 16)],
		[0, 0, 255, 255, 255, 0, 0, 255, 128, 0, 128, 255, 0, 0, 0, 0],
	)
})

test("DXT5 blocks: eight alphas between two ends, or six and both extremes", () => {
	// Alpha index i for pixel i up to 7, then the same again.
	let bits = 0n
	for (let i = 0; i < 16; i++) {
		bits |= BigInt(i % 8) << BigInt(3 * i)
	}
	const alphaBits = Array.from({ length: 6 }, (_, k) => Number((bits >> BigInt(8 * k)) & 0xffn))
	const color = [...RED, ...RED, 0, 0, 0, 0]

	const eight = decodeDds("DXT5", {
		data: new Uint8Array([210, 0, ...alphaBits, ...color]),
		width: 4,
		height: 4,
	})
	assert.deepEqual(
		Array.from({ length: 8 }, (_, i) => eight[i * 4 + 3]),
		[210, 0, 180, 150, 120, 90, 60, 30],
	)

	const six = decodeDds("DXT5", {
		data: new Uint8Array([0, 200, ...alphaBits, ...color]),
		width: 4,
		height: 4,
	})
	assert.deepEqual(
		Array.from({ length: 8 }, (_, i) => six[i * 4 + 3]),
		[0, 200, 40, 80, 120, 160, 0, 255],
	)
	assert.deepEqual([...eight.subarray(60, 64)], [255, 0, 0, 30])
})

test("DXT3 blocks keep four bits of alpha a pixel", () => {
	const alpha = [0x10, 0x32, 0x54, 0x76, 0x98, 0xba, 0xdc, 0xfe]
	const rgba = decodeDds("DXT3", {
		data: new Uint8Array([...alpha, ...BLUE, ...BLUE, 0, 0, 0, 0]),
		width: 4,
		height: 4,
	})
	assert.deepEqual(
		Array.from({ length: 16 }, (_, i) => rgba[i * 4 + 3]),
		Array.from({ length: 16 }, (_, i) => i * 17),
	)
})

test("a level smaller than a block reads only its own pixels", () => {
	const indices = [0b01, 0b10, 0, 0]
	const rgba = decodeDds("DXT1", {
		data: new Uint8Array([...RED, ...BLUE, ...indices]),
		width: 2,
		height: 2,
	})
	assert.deepEqual([...rgba], [0, 0, 255, 255, 255, 0, 0, 255, 170, 0, 85, 255, 255, 0, 0, 255])
})

test("turning the blocks over equals turning the decoded rows over", () => {
	let seed = 7
	const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) & 0xff

	for (const format of ["DXT1", "DXT3", "DXT5"] as DdsFormat[]) {
		for (const [width, height] of [
			[8, 8],
			[8, 4],
			[4, 2],
			[2, 1],
			[16, 12],
		] as const) {
			const blockBytes = format === "DXT1" ? 8 : 16
			const data = Uint8Array.from(
				{ length: Math.ceil(width / 4) * Math.ceil(height / 4) * blockBytes },
				random,
			)
			const level = { data, width, height }
			const flipped = decodeDds(format, { ...level, data: flipBlocks(format, level) })
			assert.deepEqual(
				flipped,
				flipRows(decodeDds(format, level), width, height),
				`${format} ${width}x${height}`,
			)
		}
	}
})

test("colour is multiplied by alpha, or replaced by it", () => {
	assert.deepEqual([...premultiply(new Uint8Array([255, 128, 0, 128]))], [128, 64, 0, 128])
	assert.deepEqual([...premultiply(new Uint8Array([255, 128, 0, 128]), true)], [128, 128, 128, 128])
	assert.equal(looksPremultiplied(new Uint8Array([100, 100, 100, 120, 0, 0, 0, 0])), true)
	assert.equal(looksPremultiplied(new Uint8Array([255, 255, 255, 40, 0, 0, 0, 0])), false)
})
