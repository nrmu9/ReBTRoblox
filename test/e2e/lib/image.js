// @ts-check
"use strict"

// Compares two PNGs inside the browser, which decodes them, so no image library is needed.

/** @import { Page } from "puppeteer-core" */

// A channel has to move this much for its pixel to count as changed. Less is antialiasing noise.
const CHANNEL_TOLERANCE = 32

/**
 * @param {Page} page
 * @param {Buffer} before
 * @param {Buffer} after
 * @returns {Promise<{ share: number, diff: string | null }>}
 */
const diffImages = (page, before, after) =>
	page.evaluate(
		async (before, after, tolerance) => {
			/** @param {string} base64 */
			const decode = async (base64) => {
				const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
				const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
				const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
				const ctx = canvas.getContext("2d")
				if (!ctx) {
					throw new Error("no 2d canvas")
				}
				ctx.drawImage(bitmap, 0, 0)
				return ctx.getImageData(0, 0, bitmap.width, bitmap.height)
			}

			const [a, b] = await Promise.all([decode(before), decode(after)])
			if (a.width !== b.width || a.height !== b.height) {
				return { share: 1, diff: null }
			}

			const out = new ImageData(a.width, a.height)
			let changed = 0

			/**
			 * @param {number} i
			 * @returns {[number, number]}
			 */
			const channel = (i) => [a.data[i] ?? 0, b.data[i] ?? 0]

			for (let i = 0; i < a.data.length; i += 4) {
				const [r0, r1] = channel(i)
				const [g0, g1] = channel(i + 1)
				const [b0, b1] = channel(i + 2)
				const moved =
					Math.abs(r0 - r1) > tolerance ||
					Math.abs(g0 - g1) > tolerance ||
					Math.abs(b0 - b1) > tolerance

				// Changed pixels in red over a faded copy of the new image.
				out.data[i] = moved ? 255 : r1 / 4 + 190
				out.data[i + 1] = moved ? 0 : g1 / 4 + 190
				out.data[i + 2] = moved ? 0 : b1 / 4 + 190
				out.data[i + 3] = 255
				changed += moved ? 1 : 0
			}

			if (!changed) {
				return { share: 0, diff: null }
			}

			const canvas = new OffscreenCanvas(a.width, a.height)
			canvas.getContext("2d")?.putImageData(out, 0, 0)
			const blob = await canvas.convertToBlob({ type: "image/png" })
			const bytes = new Uint8Array(await blob.arrayBuffer())
			let binary = ""
			for (let i = 0; i < bytes.length; i += 0x8000) {
				binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
			}

			return { share: changed / (a.width * a.height), diff: btoa(binary) }
		},
		before.toString("base64"),
		after.toString("base64"),
		CHANNEL_TOLERANCE,
	)

module.exports = { diffImages }
