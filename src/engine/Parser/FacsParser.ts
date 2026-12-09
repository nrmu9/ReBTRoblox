import { assert, bufferToString } from "@/util"
import { ByteReader } from "@/engine/Parser/ByteReader"

export const FACS_AXES = ["px", "py", "pz", "rx", "ry", "rz"] as const

export type FacsAxis = (typeof FACS_AXES)[number]

/** A dynamic head's face rig: each column moves the face bones by a control's full weight. */
export interface FacsData {
	boneNames: string[]
	controlNames: string[]
	/** Control index sets whose columns follow the controls', pairs first, then triples. */
	correctives: number[][]
	/** Row major. Rows are boneNames, and columns are the controls then the correctives. Rotations are in degrees. */
	transforms: Record<FacsAxis, Float32Array>
	cols: number
}

const readNames = (reader: ByteReader, size: number) => {
	const names = bufferToString(reader.Array(size)).split("\0")
	names.pop()
	return names
}

const readMatrix = (reader: ByteReader, rows: number, cols: number) => {
	const version = reader.UInt16LE()
	assert(reader.UInt32LE() === rows && reader.UInt32LE() === cols, "FACS matrix size mismatch")

	const values = new Float32Array(rows * cols)

	if (version === 1) {
		for (let i = 0; i < values.length; i++) {
			values[i] = reader.FloatLE()
		}
	} else {
		assert(version === 2, `Unknown FACS matrix version ${version}`)

		const min = reader.FloatLE()
		const step = (reader.FloatLE() - min) / 65535

		for (let i = 0; i < values.length; i++) {
			values[i] = min + reader.UInt16LE() * step
		}
	}

	return values
}

/** FileMeshFacsData, which v5 meshes end with and the v6+ FACS chunk holds. */
export const parseFacs = (data: Uint8Array): FacsData => {
	const reader = new ByteReader(data)

	const boneNamesSize = reader.UInt32LE()
	const controlNamesSize = reader.UInt32LE()
	const transformsSize = Number(reader.UInt64LE())
	const twoPoseCount = reader.UInt32LE() / 4
	const threePoseCount = reader.UInt32LE() / 6

	const boneNames = readNames(reader, boneNamesSize)
	const controlNames = readNames(reader, controlNamesSize)
	const cols = controlNames.length + twoPoseCount + threePoseCount

	const transformsEnd = reader.GetIndex() + transformsSize
	const matrix = () => readMatrix(reader, boneNames.length, cols)
	// Read one after another, so in the order the file stores them.
	const transforms: Record<FacsAxis, Float32Array> = {
		px: matrix(),
		py: matrix(),
		pz: matrix(),
		rx: matrix(),
		ry: matrix(),
		rz: matrix(),
	}

	assert(reader.GetIndex() === transformsEnd, "FACS transforms size mismatch")

	const correctives: number[][] = []

	for (let i = 0; i < twoPoseCount; i++) {
		correctives.push([reader.UInt16LE(), reader.UInt16LE()])
	}
	for (let i = 0; i < threePoseCount; i++) {
		correctives.push([reader.UInt16LE(), reader.UInt16LE(), reader.UInt16LE()])
	}

	assert(reader.GetRemaining() === 0, "FACS data has extra bytes")

	return { boneNames, controlNames, correctives, transforms, cols }
}
