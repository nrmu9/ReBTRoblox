import * as THREE from "three"
import { must } from "@/util"

// Roblox's client textures are DDS files, block compressed as DXT1, DXT3 or DXT5.

export type DdsFormat = "DXT1" | "DXT3" | "DXT5"

export interface DdsLevel {
	data: Uint8Array
	width: number
	height: number
}

export interface DdsImage {
	format: DdsFormat
	width: number
	height: number
	/** The full size first, then each mip level the file has. */
	levels: DdsLevel[]
}

const BLOCK_BYTES: Record<DdsFormat, number> = { DXT1: 8, DXT3: 16, DXT5: 16 }

const isDdsFormat = (format: string): format is DdsFormat => format in BLOCK_BYTES

/** Null for anything but a block compressed DDS file. */
export const parseDds = (buffer: ArrayBuffer): DdsImage | null => {
	const bytes = new Uint8Array(buffer)
	const view = new DataView(buffer)

	if (bytes.length < 128 || view.getUint32(0, true) !== 0x20534444 || view.getUint32(4, true) !== 124) {
		return null
	}

	const height = view.getUint32(12, true)
	const width = view.getUint32(16, true)
	const format = String.fromCharCode(...bytes.subarray(84, 88))

	if (!isDdsFormat(format) || !width || !height || width > 8192 || height > 8192) {
		return null
	}

	const blockBytes = BLOCK_BYTES[format]
	const count = Math.max(1, view.getUint32(28, true))
	const levels: DdsLevel[] = []
	let at = 128

	for (let i = 0; i < count; i++) {
		const w = Math.max(1, width >> i)
		const h = Math.max(1, height >> i)
		const size = Math.ceil(w / 4) * Math.ceil(h / 4) * blockBytes

		if (at + size > bytes.length) {
			break
		}

		levels.push({ data: bytes.subarray(at, at + size), width: w, height: h })
		at += size
	}

	return levels.length ? { format, width, height, levels } : null
}

const expand565 = (color: number, out: number[], at: number) => {
	const r = (color >> 11) & 31
	const g = (color >> 5) & 63
	const b = color & 31
	out[at] = (r << 3) | (r >> 2)
	out[at + 1] = (g << 2) | (g >> 4)
	out[at + 2] = (b << 3) | (b >> 2)
}

/** RGBA bytes of one level, rows from the top. */
export const decodeDds = (format: DdsFormat, level: DdsLevel): Uint8Array => {
	const { data, width, height } = level
	const out = new Uint8Array(width * height * 4)
	const blockBytes = BLOCK_BYTES[format]
	const across = Math.ceil(width / 4)
	const colors = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
	const alphas = [0, 0, 0, 0, 0, 0, 0, 0]

	for (let by = 0; by < Math.ceil(height / 4); by++) {
		for (let bx = 0; bx < across; bx++) {
			const block = (by * across + bx) * blockBytes
			const color = format === "DXT1" ? block : block + 8
			const c0 = (data[color] ?? 0) | ((data[color + 1] ?? 0) << 8)
			const c1 = (data[color + 2] ?? 0) | ((data[color + 3] ?? 0) << 8)
			expand565(c0, colors, 0)
			expand565(c1, colors, 3)
			// DXT1 with c0 <= c1 has a midpoint and a transparent black instead of two thirds.
			const fourColors = format !== "DXT1" || c0 > c1

			for (let k = 0; k < 3; k++) {
				const a = colors[k] ?? 0
				const b = colors[3 + k] ?? 0
				colors[6 + k] = fourColors ? (2 * a + b) / 3 : (a + b) / 2
				colors[9 + k] = fourColors ? (a + 2 * b) / 3 : 0
			}

			if (format === "DXT5") {
				const a0 = data[block] ?? 0
				const a1 = data[block + 1] ?? 0
				alphas[0] = a0
				alphas[1] = a1

				for (let i = 1; i < 7; i++) {
					alphas[i + 1] =
						a0 > a1
							? ((7 - i) * a0 + i * a1) / 7
							: i < 5
								? ((5 - i) * a0 + i * a1) / 5
								: i === 5
									? 0
									: 255
				}
			}

			const indices =
				((data[color + 4] ?? 0) |
					((data[color + 5] ?? 0) << 8) |
					((data[color + 6] ?? 0) << 16) |
					((data[color + 7] ?? 0) << 24)) >>>
				0

			for (let i = 0; i < 16; i++) {
				const x = bx * 4 + (i & 3)
				const y = by * 4 + (i >> 2)

				if (x >= width || y >= height) {
					continue
				}

				const pick = (indices >>> (2 * i)) & 3
				const o = (y * width + x) * 4
				out[o] = Math.round(colors[pick * 3] ?? 0)
				out[o + 1] = Math.round(colors[pick * 3 + 1] ?? 0)
				out[o + 2] = Math.round(colors[pick * 3 + 2] ?? 0)

				if (format === "DXT5") {
					// Three bits a pixel, 48 in all: split at 24 so they fit in a number.
					const half = i < 8 ? block + 2 : block + 5
					const bits =
						(data[half] ?? 0) | ((data[half + 1] ?? 0) << 8) | ((data[half + 2] ?? 0) << 16)
					out[o + 3] = Math.round(alphas[(bits >> (3 * (i & 7))) & 7] ?? 0)
				} else if (format === "DXT3") {
					out[o + 3] = (((data[block + (i >> 1)] ?? 0) >> ((i & 1) * 4)) & 15) * 17
				} else {
					out[o + 3] = fourColors || pick !== 3 ? 255 : 0
				}
			}
		}
	}

	return out
}

/** The same RGBA image upside down, as WebGL wants its rows bottom first. */
export const flipRows = (rgba: Uint8Array, width: number, height: number) => {
	const out = new Uint8Array(rgba.length)
	const row = width * 4

	for (let y = 0; y < height; y++) {
		out.set(rgba.subarray(y * row, y * row + row), (height - 1 - y) * row)
	}

	return out
}

/** A level's blocks upside down without decoding them: block rows reversed, and each block's pixel rows. */
export const flipBlocks = (format: DdsFormat, level: DdsLevel): Uint8Array => {
	const { data, width, height } = level
	const blockBytes = BLOCK_BYTES[format]
	const across = Math.ceil(width / 4)
	const down = Math.ceil(height / 4)
	const out = new Uint8Array(data.length)
	// Only the rows the image has are turned over, in a level shorter than a block.
	const rows = Math.min(4, height)
	const from = (r: number) => (r < rows ? rows - 1 - r : r)

	for (let by = 0; by < down; by++) {
		for (let bx = 0; bx < across; bx++) {
			const src = (by * across + bx) * blockBytes
			const dst = ((down - 1 - by) * across + bx) * blockBytes
			const color = format === "DXT1" ? 0 : 8
			out.set(data.subarray(src, src + blockBytes), dst)

			for (let r = 0; r < 4; r++) {
				out[dst + color + 4 + r] = data[src + color + 4 + from(r)] ?? 0
			}

			if (format === "DXT3") {
				for (let r = 0; r < 4; r++) {
					out[dst + r * 2] = data[src + from(r) * 2] ?? 0
					out[dst + r * 2 + 1] = data[src + from(r) * 2 + 1] ?? 0
				}
			} else if (format === "DXT5") {
				// Sixteen alpha indexes of three bits, twelve bits a row.
				let bits = 0n
				for (let k = 0; k < 6; k++) {
					bits |= BigInt(data[src + 2 + k] ?? 0) << BigInt(8 * k)
				}

				let flipped = 0n
				for (let r = 0; r < 4; r++) {
					flipped |= ((bits >> BigInt(12 * from(r))) & 0xfffn) << BigInt(12 * r)
				}

				for (let k = 0; k < 6; k++) {
					out[dst + 2 + k] = Number((flipped >> BigInt(8 * k)) & 0xffn)
				}
			}
		}
	}

	return out
}

const S3TC_FORMATS: Record<DdsFormat, THREE.CompressedPixelFormat> = {
	DXT1: THREE.RGBA_S3TC_DXT1_Format,
	DXT3: THREE.RGBA_S3TC_DXT3_Format,
	DXT5: THREE.RGBA_S3TC_DXT5_Format,
}

/** Whether the colour never outshines the alpha, as in a file saved already multiplied by it. */
export const looksPremultiplied = (rgba: Uint8Array) => {
	let over = 0

	for (let i = 0; i < rgba.length; i += 4) {
		const a = rgba[i + 3] ?? 0

		// Block compression shifts colour and alpha a little apart.
		if (Math.max(rgba[i] ?? 0, rgba[i + 1] ?? 0, rgba[i + 2] ?? 0) > a + 8) {
			over++
		}
	}

	return over * 100 < rgba.length / 4
}

/**
 * How a texture's colour is read. "premultiplied" is as saved, already multiplied by alpha.
 * "straight" is multiplied by alpha now. "alpha" is white, shaped by alpha alone.
 */
export type DdsColour = "premultiplied" | "straight" | "alpha"

/** Colour multiplied by alpha, or replaced by it, in place. */
export const premultiply = (rgba: Uint8Array, alphaOnly = false) => {
	for (let i = 0; i < rgba.length; i += 4) {
		const a = rgba[i + 3] ?? 0
		rgba[i] = alphaOnly ? a : Math.round(((rgba[i] ?? 0) * a) / 255)
		rgba[i + 1] = alphaOnly ? a : Math.round(((rgba[i + 1] ?? 0) * a) / 255)
		rgba[i + 2] = alphaOnly ? a : Math.round(((rgba[i + 2] ?? 0) * a) / 255)
	}

	return rgba
}

/** A premultiplied texture the right way up for three. Compressed when the GPU reads S3TC and the colour needs no change. */
export const ddsTexture = (image: DdsImage, colour: DdsColour, s3tc: boolean): THREE.Texture => {
	const full = image.levels.length === Math.floor(Math.log2(Math.max(image.width, image.height))) + 1
	let texture: THREE.Texture

	if (s3tc && colour === "premultiplied") {
		const mipmaps = image.levels.map((level) => ({ ...level, data: flipBlocks(image.format, level) }))
		texture = new THREE.CompressedTexture(mipmaps, image.width, image.height, S3TC_FORMATS[image.format])
	} else {
		const mipmaps = image.levels.map((level) => {
			const rgba = decodeDds(image.format, level)

			if (colour !== "premultiplied") {
				premultiply(rgba, colour === "alpha")
			}

			return { ...level, data: flipRows(rgba, level.width, level.height) }
		})
		const top = must(mipmaps[0], "top mipmap")
		texture = new THREE.DataTexture(top.data, top.width, top.height, THREE.RGBAFormat)
		texture.mipmaps = mipmaps
	}

	texture.generateMipmaps = false
	texture.minFilter = full ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
	texture.magFilter = THREE.LinearFilter
	texture.premultiplyAlpha = false
	texture.needsUpdate = true
	return texture
}
