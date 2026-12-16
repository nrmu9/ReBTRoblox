import { assert, assertWarn, bufferToString, must } from "@/util"
import { ByteReader } from "@/engine/Parser/ByteReader"
import { DracoBitstream } from "@/engine/Parser/DracoBitstream"
import { parseFacs, type FacsData } from "@/engine/Parser/FacsParser"
import type { CFrameTuple } from "@/engine/types"

export interface MeshBone {
	name?: string
	parent?: MeshBone | undefined
	lodParent?: MeshBone | undefined
	culling?: number
	cframe?: CFrameTuple
}

/** Stored as the rotation, then the position. */
const readBoneCFrame = (reader: ByteReader): CFrameTuple => {
	const r00 = reader.FloatLE()
	const r01 = reader.FloatLE()
	const r02 = reader.FloatLE()
	const r10 = reader.FloatLE()
	const r11 = reader.FloatLE()
	const r12 = reader.FloatLE()
	const r20 = reader.FloatLE()
	const r21 = reader.FloatLE()
	const r22 = reader.FloatLE()
	const x = reader.FloatLE()
	const y = reader.FloatLE()
	const z = reader.FloatLE()

	return [x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22]
}

export interface Mesh {
	vertices: Float32Array
	normals: Float32Array
	tangents?: Float32Array
	uvs: Float32Array
	faces: Uint32Array
	lods: number[]
	vertexColors?: Uint8Array | null
	skinIndices?: Uint16Array
	skinWeights?: Float32Array
	bones?: MeshBone[]
	facs?: FacsData

	/** Highest detail level, extracted lazily by the avatar when lods allow. */
	firstLod?: Mesh
}

/** Skin indices are per subset. This turns them into indices into the mesh's bones. */
const remapBones = (
	skinIndices: Uint16Array,
	boneIndices: number[],
	vertsBegin: number,
	vertsEnd: number,
) => {
	for (let i = vertsBegin * 4; i < vertsEnd * 4; i++) {
		skinIndices[i] = boneIndices[skinIndices[i] ?? 0] ?? 0
	}
}

/** A face rig that fails to read leaves the head in its neutral pose. */
const readFacs = (mesh: Mesh, data: Uint8Array) => {
	try {
		mesh.facs = parseFacs(data)
	} catch (err) {
		console.warn("[RBXMeshParser] Bad FACS data", err)
	}
}

/** Some uploads have spaces after the version. */
const skipHeader = (reader: ByteReader, version: string) => {
	assert(reader.String(12) === `version ${version}`, "Bad header")

	let byte = reader.UInt8()
	while (byte === 0x20 || byte === 0x0d) {
		byte = reader.UInt8()
	}

	assert(byte === 0x0a, "Bad newline")
}

export const RBXMeshParser = {
	parse(buffer: ArrayBuffer | Uint8Array): Mesh {
		const reader = new ByteReader(buffer)
		assert(reader.String(8) === "version ", "Invalid mesh file")

		const version = reader.String(4)
		switch (version) {
			case "1.00":
			case "1.01":
				return this.parseText(bufferToString(buffer))
			case "2.00":
			case "3.00":
			case "3.01":
			case "4.00":
			case "4.01":
			case "5.00":
				return this.parseBin(buffer, version)
			case "6.00":
			case "7.00":
				return this.parseChunked(buffer, version)
			default:
				throw new Error(`Unsupported mesh version '${version}'`)
		}
	},

	parseText(str: string): Mesh {
		const lines = str.split(/\r?\n/)
		assert(lines.length === 3, "Invalid mesh version 1 file (Wrong amount of lines)")

		const version = lines[0]?.trimEnd()
		const faceCount = Number(lines[1])
		const data = lines[2] ?? ""

		const vectors = data.replace(/\s+/g, "").slice(1, -1).split("][")
		assert(vectors.length === faceCount * 9, "Length mismatch")

		const scaleMultiplier = version === "version 1.00" ? 0.5 : 1
		const vertexCount = faceCount * 3
		const vertices = new Float32Array(vertexCount * 3)
		const normals = new Float32Array(vertexCount * 3)
		const uvs = new Float32Array(vertexCount * 2)
		const faces = new Uint32Array(vertexCount)

		for (let i = 0; i < vertexCount; i++) {
			const n = i * 3
			const vertex = must(vectors[n], "vertex").split(",")
			const normal = must(vectors[n + 1], "normal").split(",")
			const uv = must(vectors[n + 2], "uv").split(",")

			vertices[n] = Number(vertex[0]) * scaleMultiplier
			vertices[n + 1] = Number(vertex[1]) * scaleMultiplier
			vertices[n + 2] = Number(vertex[2]) * scaleMultiplier

			normals[n] = Number(normal[0])
			normals[n + 1] = Number(normal[1])
			normals[n + 2] = Number(normal[2])

			uvs[i * 2] = Number(uv[0])
			uvs[i * 2 + 1] = Number(uv[1])
			faces[i] = i
		}

		return { vertices, normals, uvs, faces, lods: [0, faceCount] }
	},

	parseBin(buffer: ArrayBuffer | Uint8Array, version: string): Mesh {
		const reader = new ByteReader(buffer)
		skipHeader(reader, version)

		const begin = reader.GetIndex()

		let headerSize: number
		let vertexSize: number
		let faceSize = 12
		let lodSize = 4
		let nameTableSize = 0
		let facsDataFormat = 0
		let facsDataSize = 0

		let lodCount = 0
		let vertexCount: number
		let faceCount: number
		let boneCount = 0
		let subsetCount = 0

		if (version === "2.00") {
			headerSize = reader.UInt16LE()
			assert(headerSize >= 12, `Invalid header size ${headerSize}`)

			vertexSize = reader.UInt8()
			faceSize = reader.UInt8()
			vertexCount = reader.UInt32LE()
			faceCount = reader.UInt32LE()
		} else if (version.startsWith("3.")) {
			headerSize = reader.UInt16LE()
			assert(headerSize >= 16, `Invalid header size ${headerSize}`)

			vertexSize = reader.UInt8()
			faceSize = reader.UInt8()
			lodSize = reader.UInt16LE()
			lodCount = reader.UInt16LE()
			vertexCount = reader.UInt32LE()
			faceCount = reader.UInt32LE()
		} else if (version.startsWith("4.")) {
			headerSize = reader.UInt16LE()
			assert(headerSize >= 24, `Invalid header size ${headerSize}`)

			reader.Jump(2) // uint16 lodType;
			vertexCount = reader.UInt32LE()
			faceCount = reader.UInt32LE()
			lodCount = reader.UInt16LE()
			boneCount = reader.UInt16LE()
			nameTableSize = reader.UInt32LE()
			subsetCount = reader.UInt16LE()
			reader.Jump(2) // byte numHighQualityLODs, unused;

			vertexSize = 40
		} else if (version.startsWith("5.")) {
			headerSize = reader.UInt16LE()
			assert(headerSize >= 32, `Invalid header size ${headerSize}`)

			reader.Jump(2) // uint16 meshCount;
			vertexCount = reader.UInt32LE()
			faceCount = reader.UInt32LE()
			lodCount = reader.UInt16LE()
			boneCount = reader.UInt16LE()
			nameTableSize = reader.UInt32LE()
			subsetCount = reader.UInt16LE()
			reader.Jump(2) // byte numHighQualityLODs, unused;
			facsDataFormat = reader.UInt32LE()
			facsDataSize = reader.UInt32LE()

			vertexSize = 40
		} else {
			// Only if the caller's version switch drifts from this one.
			throw new Error(`Unsupported mesh version ${version}`)
		}

		reader.SetIndex(begin + headerSize)

		assert(vertexSize >= 36, `Invalid vertex size ${vertexSize}`)
		assert(faceSize >= 12, `Invalid face size ${faceSize}`)
		assert(lodSize >= 4, `Invalid lod size ${lodSize}`)

		const fileEnd =
			reader.GetIndex() +
			vertexCount * vertexSize +
			(boneCount > 0 ? vertexCount * 8 : 0) +
			faceCount * faceSize +
			lodCount * lodSize +
			boneCount * 60 +
			nameTableSize +
			subsetCount * 72 +
			facsDataSize

		assert(
			fileEnd === reader.GetLength(),
			`Invalid file size (expected ${reader.GetLength()}, got ${fileEnd})`,
		)

		const faces = new Uint32Array(faceCount * 3)
		const vertices = new Float32Array(vertexCount * 3)
		const normals = new Float32Array(vertexCount * 3)
		const uvs = new Float32Array(vertexCount * 2)
		const tangents = new Float32Array(vertexCount * 4)
		const vertexColors = vertexSize >= 40 ? new Uint8Array(vertexCount * 4) : null
		const lods: number[] = []

		const mesh: Mesh = {
			vertexColors: vertexColors,
			vertices: vertices,
			tangents: tangents,
			normals: normals,
			faces: faces,
			lods: lods,
			uvs: uvs,
		}

		for (let i = 0; i < vertexCount; i++) {
			vertices[i * 3] = reader.FloatLE()
			vertices[i * 3 + 1] = reader.FloatLE()
			vertices[i * 3 + 2] = reader.FloatLE()

			normals[i * 3] = reader.FloatLE()
			normals[i * 3 + 1] = reader.FloatLE()
			normals[i * 3 + 2] = reader.FloatLE()

			uvs[i * 2] = reader.FloatLE()
			uvs[i * 2 + 1] = 1 - reader.FloatLE()

			// tangents are mapped from [0, 254] to [-1, 1]
			tangents[i * 4] = reader.UInt8() / 127 - 1
			tangents[i * 4 + 1] = reader.UInt8() / 127 - 1
			tangents[i * 4 + 2] = reader.UInt8() / 127 - 1
			tangents[i * 4 + 3] = reader.UInt8() / 127 - 1

			if (vertexColors) {
				vertexColors[i * 4] = reader.UInt8()
				vertexColors[i * 4 + 1] = reader.UInt8()
				vertexColors[i * 4 + 2] = reader.UInt8()
				vertexColors[i * 4 + 3] = reader.UInt8()

				reader.Jump(vertexSize - 40)
			} else {
				reader.Jump(vertexSize - 36)
			}
		}

		if (boneCount > 0) {
			const skinIndices = (mesh.skinIndices = new Uint16Array(vertexCount * 4))
			const skinWeights = (mesh.skinWeights = new Float32Array(vertexCount * 4))

			for (let i = 0; i < vertexCount; i++) {
				skinIndices[i * 4 + 0] = reader.UInt8()
				skinIndices[i * 4 + 1] = reader.UInt8()
				skinIndices[i * 4 + 2] = reader.UInt8()
				skinIndices[i * 4 + 3] = reader.UInt8()
				skinWeights[i * 4 + 0] = reader.UInt8() / 255
				skinWeights[i * 4 + 1] = reader.UInt8() / 255
				skinWeights[i * 4 + 2] = reader.UInt8() / 255
				skinWeights[i * 4 + 3] = reader.UInt8() / 255
			}
		}

		for (let i = 0; i < faceCount; i++) {
			faces[i * 3] = reader.UInt32LE()
			faces[i * 3 + 1] = reader.UInt32LE()
			faces[i * 3 + 2] = reader.UInt32LE()

			reader.Jump(faceSize - 12)
		}

		if (lodCount <= 2) {
			// Roblox ignores lod levels unless there are at least 3.
			lods.push(0, faceCount)
			reader.Jump(lodCount * lodSize)
		} else {
			for (let i = 0; i < lodCount; i++) {
				lods.push(reader.UInt32LE())
				reader.Jump(lodSize - 4)
			}
		}

		if (boneCount > 0) {
			const nameTableStart = reader.GetIndex() + boneCount * 60

			mesh.bones = new Array<MeshBone>(boneCount)

			for (let i = 0; i < boneCount; i++) {
				const bone: MeshBone = {}

				const nameStart = nameTableStart + reader.UInt32LE()
				const nameEnd = reader.indexOf(0, nameStart)

				bone.name = bufferToString(reader.subarray(nameStart, nameEnd))
				bone.parent = mesh.bones[reader.UInt16LE()]
				bone.lodParent = mesh.bones[reader.UInt16LE()]
				bone.culling = reader.FloatLE()
				bone.cframe = readBoneCFrame(reader)

				mesh.bones[i] = bone
			}
		}

		if (nameTableSize > 0) {
			reader.Jump(nameTableSize)
		}

		if (subsetCount > 0) {
			const boneIndices: number[] = []

			for (let i = 0; i < subsetCount; i++) {
				reader.UInt32LE() // facesBegin
				reader.UInt32LE() // facesLength
				const vertsBegin = reader.UInt32LE()
				const vertsLength = reader.UInt32LE()
				reader.UInt32LE() // numBoneIndices

				for (let i = 0; i < 26; i++) {
					boneIndices[i] = reader.UInt16LE()
				}

				const vertsEnd = vertsBegin + vertsLength
				if (vertsEnd > vertsBegin) {
					remapBones(must(mesh.skinIndices, "skinIndices"), boneIndices, vertsBegin, vertsEnd)
				}
			}
		}

		if (facsDataSize > 0) {
			const facsData = reader.Array(facsDataSize)

			if (facsDataFormat === 1) {
				readFacs(mesh, facsData)
			}
		}

		return mesh
	},

	parseChunked(buffer: ArrayBuffer | Uint8Array, version: string): Mesh {
		const reader = new ByteReader(buffer)
		skipHeader(reader, version)

		const mesh = {} as Mesh

		while (reader.GetRemaining() >= 16) {
			const chunkType = reader.String(8)
			const chunkVersion = reader.UInt32LE()
			const chunkSize = reader.UInt32LE()
			const chunkData = reader.Array(chunkSize)

			switch (chunkType) {
				case "COREMESH": {
					const chunk = new ByteReader(chunkData)

					switch (chunkVersion) {
						case 1: {
							const numVerts = chunk.UInt32LE()

							const vertices = (mesh.vertices = new Float32Array(numVerts * 3))
							const normals = (mesh.normals = new Float32Array(numVerts * 3))
							const uvs = (mesh.uvs = new Float32Array(numVerts * 2))
							const tangents = (mesh.tangents = new Float32Array(numVerts * 4))
							const vertexColors = (mesh.vertexColors = new Uint8Array(numVerts * 4))

							for (let i = 0; i < numVerts; i++) {
								vertices[i * 3] = chunk.FloatLE()
								vertices[i * 3 + 1] = chunk.FloatLE()
								vertices[i * 3 + 2] = chunk.FloatLE()

								normals[i * 3] = chunk.FloatLE()
								normals[i * 3 + 1] = chunk.FloatLE()
								normals[i * 3 + 2] = chunk.FloatLE()

								uvs[i * 2] = chunk.FloatLE()
								uvs[i * 2 + 1] = 1 - chunk.FloatLE()

								// tangents are mapped from [0, 254] to [-1, 1]
								tangents[i * 4] = chunk.UInt8() / 127 - 1
								tangents[i * 4 + 1] = chunk.UInt8() / 127 - 1
								tangents[i * 4 + 2] = chunk.UInt8() / 127 - 1
								tangents[i * 4 + 3] = chunk.UInt8() / 127 - 1

								vertexColors[i * 4] = chunk.UInt8()
								vertexColors[i * 4 + 1] = chunk.UInt8()
								vertexColors[i * 4 + 2] = chunk.UInt8()
								vertexColors[i * 4 + 3] = chunk.UInt8()
							}

							const numFaces = chunk.UInt32LE()
							const faces = (mesh.faces = new Uint32Array(numFaces * 3))

							for (let i = 0; i < numFaces; i++) {
								faces[i * 3] = chunk.UInt32LE()
								faces[i * 3 + 1] = chunk.UInt32LE()
								faces[i * 3 + 2] = chunk.UInt32LE()
							}

							if (!mesh.lods) {
								mesh.lods = [0, numFaces]
							}

							break
						}
						case 2: {
							const bitstreamSize = chunk.UInt32LE()
							const stream = new ByteReader(chunk.Array(bitstreamSize))

							const data = DracoBitstream.parse(stream)

							assertWarn(
								stream.GetRemaining() === 0,
								"[ReBTRoblox] Draco bitstream has extra data",
							)

							for (const attribute of data.attributes) {
								switch (attribute.uniqueId) {
									case 0: // Position
										mesh.vertices = Float32Array.from(
											must(attribute.output, "draco output"),
										)
										break
									case 1: // Normals
										mesh.normals = Float32Array.from(
											must(attribute.output, "draco output"),
										)
										break
									case 2: // UVs
										const uvs = (mesh.uvs = Float32Array.from(
											must(attribute.output, "draco output"),
										))

										for (let i = 1; i < uvs.length; i += 2) {
											uvs[i] = 1 - (uvs[i] ?? 0)
										}
										break
									case 3: // Probably tangents.
										const tangents = (mesh.tangents = Float32Array.from(
											must(attribute.output, "draco output"),
										))

										for (let i = 0; i < tangents.length; i++) {
											tangents[i] = (tangents[i] ?? 0) / 127 - 1
										}
										break
									case 4: // Colors
										mesh.vertexColors = Uint8Array.from(
											must(attribute.output, "draco output"),
										)
										break
									default:
										console.warn("[ReBTRoblox] Unknown draco attribute", attribute)
								}
							}

							const faces = (mesh.faces = Uint32Array.from(data.faces))

							if (!mesh.lods) {
								mesh.lods = [0, faces.length / 3]
							}

							break
						}
						default:
							console.warn(`[RBXMeshParser] Unknown COREMESH version ${chunkVersion}'`)
					}

					assertWarn(chunk.GetRemaining() === 0, "[RBXMeshParser] COREMESH chunk has extra data")

					break
				}
				case "LODS\0\0\0\0": {
					const chunk = new ByteReader(chunkData)

					switch (chunkVersion) {
						case 1: {
							chunk.UInt16LE() // lodType
							chunk.UInt8() // numHighQualityLODs

							const numLods = chunk.UInt32LE()

							if (numLods <= 2) {
								// Roblox ignores lod levels unless there are at least 3.
								chunk.Jump(numLods * 4)
							} else {
								const lods: number[] = (mesh.lods = [])

								for (let i = 0; i < numLods; i++) {
									lods.push(chunk.UInt32LE())
								}
							}

							break
						}
						default:
							console.warn(`[RBXMeshParser] Unknown LODS version ${chunkVersion}'`)
					}

					assertWarn(chunk.GetRemaining() === 0, "[RBXMeshParser] LODS chunk has extra data")
					break
				}
				case "SKINNING": {
					const chunk = new ByteReader(chunkData)

					switch (chunkVersion) {
						case 1: {
							const numVerts = chunk.UInt32LE()

							const skinIndices = (mesh.skinIndices = new Uint16Array(numVerts * 4))
							const skinWeights = (mesh.skinWeights = new Float32Array(numVerts * 4))

							for (let i = 0; i < numVerts; i++) {
								skinIndices[i * 4 + 0] = chunk.UInt8()
								skinIndices[i * 4 + 1] = chunk.UInt8()
								skinIndices[i * 4 + 2] = chunk.UInt8()
								skinIndices[i * 4 + 3] = chunk.UInt8()
								skinWeights[i * 4 + 0] = chunk.UInt8() / 255
								skinWeights[i * 4 + 1] = chunk.UInt8() / 255
								skinWeights[i * 4 + 2] = chunk.UInt8() / 255
								skinWeights[i * 4 + 3] = chunk.UInt8() / 255
							}

							const numBones = chunk.UInt32LE()

							const bones = (mesh.bones = new Array<MeshBone>(numBones))
							const nameTableOffset = chunk.GetIndex() + numBones * 60 + 4

							for (let i = 0; i < numBones; i++) {
								const bone: MeshBone = {}

								const nameStart = nameTableOffset + chunk.UInt32LE()
								const nameEnd = chunk.indexOf(0, nameStart)

								bone.name = bufferToString(chunk.subarray(nameStart, nameEnd))
								bone.parent = bones[chunk.UInt16LE()]
								bone.lodParent = bones[chunk.UInt16LE()]
								bone.culling = chunk.FloatLE()
								bone.cframe = readBoneCFrame(chunk)

								bones[i] = bone
							}

							const nameTableSize = chunk.UInt32LE()
							chunk.Jump(nameTableSize)

							const numSubsets = chunk.UInt32LE()
							const boneIndices: number[] = []

							for (let i = 0; i < numSubsets; i++) {
								chunk.UInt32LE() // facesBegin
								chunk.UInt32LE() // facesLength
								const vertsBegin = chunk.UInt32LE()
								const vertsLength = chunk.UInt32LE()
								chunk.UInt32LE() // numBoneIndices

								for (let i = 0; i < 26; i++) {
									boneIndices[i] = chunk.UInt16LE()
								}

								remapBones(skinIndices, boneIndices, vertsBegin, vertsBegin + vertsLength)
							}

							break
						}
						default:
							console.warn(`[RBXMeshParser] Unknown SKINNING version ${chunkVersion}'`)
					}

					assertWarn(chunk.GetRemaining() === 0, "[RBXMeshParser] SKINNING chunk has extra data")
					break
				}
				case "FACS\0\0\0\0": {
					const chunk = new ByteReader(chunkData)

					if (chunkVersion === 1) {
						readFacs(mesh, chunk.Array(chunk.UInt32LE()))
					} else {
						console.warn(`[RBXMeshParser] Unknown FACS version ${chunkVersion}`)
					}
					break
				}
				case "HSRAVIS\0": {
					// Per-face "always visible" flags for HSR, which comes baked into the layered render.
					break
				}
				default:
					console.warn(`[RBXMeshParser] Unknown chunkType ${chunkType}'`)
			}
		}

		assertWarn(reader.GetRemaining() === 0, "[RBXMeshParser] Chunked mesh has extra data")

		return mesh
	},
}
