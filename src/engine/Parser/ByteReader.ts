import { assert, bufferToString } from "@/util"
import * as fzstd from "fzstd"

const optionalNumber = (value: unknown) => (typeof value === "number" ? value : undefined)

export class ByteReader extends Uint8Array<ArrayBuffer> {
	static Converter = new DataView(new ArrayBuffer(8))

	index = 0
	view: DataView

	// Permissive signature: Uint8Array methods like subarray construct via species.
	constructor(...args: unknown[]) {
		const [source, offset, length] = args
		const view = source instanceof Uint8Array ? source : null
		const buffer = view ? view.buffer : source

		assert(
			buffer instanceof ArrayBuffer || buffer instanceof window.ArrayBuffer,
			"buffer is not an ArrayBuffer",
		)
		super(
			buffer,
			view ? view.byteOffset : optionalNumber(offset),
			view ? view.byteLength : optionalNumber(length),
		)

		this.view = new DataView(this.buffer, this.byteOffset, this.byteLength)
	}

	SetIndex(n: number): void {
		this.index = n
	}
	GetIndex() {
		return this.index
	}
	GetRemaining() {
		return this.length - this.index
	}
	GetLength() {
		return this.length
	}
	Jump(n: number): void {
		this.index += n
	}

	Array(n: number): Uint8Array {
		const result = new Uint8Array(this.buffer, this.byteOffset + this.index, n)
		this.index += n
		return result
	}

	Match(match: string | ArrayLike<number>): boolean {
		let index = this.index

		if (typeof match === "string") {
			for (let i = 0; i < match.length; i++) {
				if (match.charCodeAt(i) !== this[index++]) {
					return false
				}
			}
		} else {
			for (let i = 0; i < match.length; i++) {
				if (match[i] !== this[index++]) {
					return false
				}
			}
		}

		this.index += match.length
		return true
	}

	Byte() {
		return this.view.getUint8(this.index++)
	}
	UInt8() {
		return this.view.getUint8(this.index++)
	}
	UInt16LE() {
		return this.view.getUint16((this.index += 2) - 2, true)
	}
	UInt16BE() {
		return this.view.getUint16((this.index += 2) - 2, false)
	}
	UInt32LE() {
		return this.view.getUint32((this.index += 4) - 4, true)
	}
	PeekUInt32LE() {
		return this.view.getUint32(this.index, true)
	}
	UInt32BE() {
		return this.view.getUint32((this.index += 4) - 4, false)
	}
	UInt64LE() {
		return this.view.getBigUint64((this.index += 8) - 8, true)
	}
	UInt64BE() {
		return this.view.getBigUint64((this.index += 8) - 8, false)
	}

	Int8() {
		return this.view.getInt8(this.index++)
	}
	Int16LE() {
		return this.view.getInt16((this.index += 2) - 2, true)
	}
	Int16BE() {
		return this.view.getInt16((this.index += 2) - 2, false)
	}
	Int32LE() {
		return this.view.getInt32((this.index += 4) - 4, true)
	}
	Int32BE() {
		return this.view.getInt32((this.index += 4) - 4, false)
	}
	Int64LE() {
		return this.view.getBigInt64((this.index += 8) - 8, true)
	}
	Int64BE() {
		return this.view.getBigInt64((this.index += 8) - 8, false)
	}

	FloatLE() {
		return this.view.getFloat32((this.index += 4) - 4, true)
	}
	FloatBE() {
		return this.view.getFloat32((this.index += 4) - 4, false)
	}
	DoubleLE() {
		return this.view.getFloat64((this.index += 8) - 8, true)
	}
	DoubleBE() {
		return this.view.getFloat64((this.index += 8) - 8, false)
	}

	String(n: number): string {
		return bufferToString(this.Array(n))
	}

	Zstd(comLength: number, decomLength: number, output?: Uint8Array): Uint8Array {
		assert(this.GetRemaining() >= comLength, "[ByteReader.Zstd] unexpected eof")

		if (!output || output.length < decomLength) {
			output = new Uint8Array(decomLength)
		} else if (output.length > decomLength) {
			output = output.subarray(0, decomLength)
		}

		fzstd.decompress(this.subarray(this.index, this.index + comLength), output)

		return output
	}

	LZ4(comLength: number, decomLength: number, output?: Uint8Array): Uint8Array {
		assert(this.GetRemaining() >= comLength, "[ByteReader.LZ4] unexpected eof")

		if (!output || output.length < decomLength) {
			output = new Uint8Array(decomLength)
		} else if (output.length > decomLength) {
			output = output.subarray(0, decomLength)
		}

		const endIndex = this.index + comLength
		let outputIndex = 0
		let lastByte = 0

		while (true) {
			const token = this[this.index++] ?? 0
			let literalLength = token >> 4

			if (literalLength === 0xf) {
				do {
					lastByte = this[this.index++] ?? 0
					literalLength += lastByte
				} while (lastByte === 0xff)
			}

			assert(this.index + literalLength <= endIndex, "[ByteReader.LZ4] unexpected eof")
			assert(outputIndex + literalLength <= decomLength, "[ByteReader.LZ4] output size mismatch")

			if (literalLength > 0) {
				output.set(
					new Uint8Array(this.buffer, this.byteOffset + this.index, literalLength),
					outputIndex,
				)
				outputIndex += literalLength
				this.index += literalLength
			}

			if (this.index === endIndex) {
				break
			}

			const offset = this.UInt16LE()
			assert(offset > 0 && offset <= outputIndex, "[ByteReader.LZ4] invalid match offset")
			let matchIndex = outputIndex - offset
			let matchLength = token & 0xf

			if (matchLength === 0xf) {
				do {
					lastByte = this[this.index++] ?? 0
					matchLength += lastByte
				} while (lastByte === 0xff)
			}

			matchLength += 4 // LZ4's minimum match length

			assert(outputIndex + matchLength <= decomLength, "[ByteReader.LZ4] output size mismatch")

			if (offset >= matchLength) {
				output.copyWithin(outputIndex, matchIndex, matchIndex + matchLength)
				outputIndex += matchLength
			} else {
				for (let i = 0; i < matchLength; i++) {
					output[outputIndex++] = output[matchIndex++] ?? 0
				}
			}
		}

		assert(this.index === endIndex, "[ByteReader.LZ4] input size mismatch")
		assert(outputIndex === decomLength, "[ByteReader.LZ4] output size mismatch")

		return output
	}

	RBXInterleavedUInt16(count: number, result: number[]): number[] {
		for (let i = 0; i < count; i++) {
			result[i] =
				(this[this.index + i + count * 0] ?? 0) * 256 + (this[this.index + i + count * 1] ?? 0)
		}

		this.Jump(count * 2)
		return result
	}

	RBXInterleavedUInt32(count: number, result: number[]): number[] {
		for (let i = 0; i < count; i++) {
			result[i] =
				(this[this.index + i + count * 0] ?? 0) * 16777216 +
				(this[this.index + i + count * 1] ?? 0) * 65536 +
				(this[this.index + i + count * 2] ?? 0) * 256 +
				(this[this.index + i + count * 3] ?? 0)
		}

		this.Jump(count * 4)
		return result
	}

	RBXInterleavedUInt64(count: number, result: bigint[]) {
		for (let i = 0; i < count; i++) {
			result[i] =
				(BigInt(
					(this[this.index + i + count * 0] ?? 0) * 16777216 +
						(this[this.index + i + count * 1] ?? 0) * 65536 +
						(this[this.index + i + count * 2] ?? 0) * 256 +
						(this[this.index + i + count * 3] ?? 0),
				) <<
					32n) |
				BigInt(
					(this[this.index + i + count * 4] ?? 0) * 16777216 +
						(this[this.index + i + count * 5] ?? 0) * 65536 +
						(this[this.index + i + count * 6] ?? 0) * 256 +
						(this[this.index + i + count * 7] ?? 0),
				)
		}

		this.Jump(count * 8)
		return result
	}

	RBXInterleavedInt16(count: number, result: number[]): number[] {
		this.RBXInterleavedUInt16(count, result)

		for (let i = 0; i < count; i++) {
			const value = result[i] ?? 0
			result[i] = value % 2 ? -(value + 1) / 2 : value / 2
		}

		return result
	}

	RBXInterleavedInt32(count: number, result: number[]): number[] {
		this.RBXInterleavedUInt32(count, result)

		for (let i = 0; i < count; i++) {
			const value = result[i] ?? 0
			result[i] = value % 2 ? -(value + 1) / 2 : value / 2
		}

		return result
	}

	RBXInterleavedInt64(count: number, result: bigint[]) {
		this.RBXInterleavedUInt64(count, result)

		for (let i = 0; i < count; i++) {
			const value = result[i] ?? 0n
			result[i] = value % 2n ? -(value + 1n) / 2n : value / 2n
		}

		return result
	}

	RBXInterleavedFloat(count: number, result: number[]): number[] {
		this.RBXInterleavedUInt32(count, result)

		for (let i = 0; i < count; i++) {
			const uint32 = result[i] ?? 0
			ByteReader.Converter.setUint32(0, (uint32 << 31) | (uint32 >>> 1))
			result[i] = ByteReader.Converter.getFloat32(0)
		}

		return result
	}
}
