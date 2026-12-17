import { assert, assertWarn, bufferToString, must } from "@/util"
import { ByteReader } from "@/engine/Parser/ByteReader"
import { yieldToMain } from "@/engine/yieldToMain"
import { isRecord } from "@/platform/pageInput"

const RBXDataTypes = [
	"Unknown",
	"string",
	"bool",
	"int",
	"float",
	"double",
	"UDim",
	"UDim2",
	"Ray",
	"Faces",
	"Axes",
	"BrickColor",
	"Color3",
	"Vector2",
	"Vector3",
	"Vector2int16",
	"CFrame",
	"Quaternion",
	"Enum",
	"Instance",
	"Vector3int16",
	"NumberSequence",
	"ColorSequence",
	"NumberRange",
	"Rect2D",
	"PhysicalProperties",
	"Color3uint8",
	"int64",
	"SharedString",
	"UnknownScriptFormat",
	"Optional",
	"UniqueId",
	"Font",
	"SecurityCapabilities",
	"Content",
] as const

export type RBXDataType = (typeof RBXDataTypes)[number]

export type RBXVector2 = [number, number]
export type RBXVector3 = [number, number, number]
/** Position xyz, then a row-major 3x3 rotation. */
export type RBXCFrame = [
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
	number,
]
/** Scale, offset. */
export type RBXUDim = [number, number]

export interface RBXNumberKey {
	Time: number
	Value: number
	Envelope: number
}

export interface RBXColorKey {
	Time: number
	Value: RBXVector3
}

/** Roblox's ContentSourceType. */
export const ContentSource = { None: 0, Uri: 1, Object: 2, Opaque: 3 } as const

export type RBXContent =
	| { SourceType: typeof ContentSource.None }
	| { SourceType: typeof ContentSource.Uri; Uri: string }
	/** The referent of an instance in the same file. */
	| { SourceType: typeof ContentSource.Object; Object: number }
	/** An object kept outside the file, which isn't read. */
	| { SourceType: typeof ContentSource.Opaque }

export interface RBXFont {
	Family: string
	Weight: number
	Style: number
	CachedFaceId: string
}

export interface RBXPhysicalProperties {
	Density: number
	Friction: number
	Elasticity: number
	FrictionWeight: number
	ElasticityWeight: number
	AcousticAbsorption?: number
}

/** A property's value as the parsers store it: Color3 and vectors as arrays, flags (Faces, Axes) as records. */
export type RBXValue =
	| string
	| number
	| boolean
	| bigint
	| RBXInstance
	| number[]
	| RBXCFrame
	| number[][]
	| RBXNumberKey[]
	| RBXColorKey[]
	| RBXContent
	| RBXFont
	| RBXPhysicalProperties
	| Record<string, boolean>

export interface RBXProperty {
	type: RBXDataType
	value: RBXValue
}

const dataTypes: ReadonlySet<string> = new Set(RBXDataTypes)
const isDataType = (type: string): type is RBXDataType => dataTypes.has(type)

const RBXInstanceUtils = {
	findFirstChild(target: RBXInstance | RBXInstance[], name: string, recursive = false): RBXInstance | null {
		const children = target instanceof RBXInstance ? target.Children : target

		for (const child of children) {
			if (child.getProperty("Name") === name) {
				return child
			}
		}

		if (recursive) {
			const arrays = [children]

			while (arrays.length) {
				for (const desc of arrays.shift() ?? []) {
					if (desc.getProperty("Name") === name) {
						return desc
					}

					if (desc.Children.length) {
						arrays.push(desc.Children)
					}
				}
			}
		}

		return null
	},

	findFirstChildOfClass(
		target: RBXInstance | RBXInstance[],
		className: string,
		recursive = false,
	): RBXInstance | null {
		const children = target instanceof RBXInstance ? target.Children : target

		for (const child of children) {
			if (child.getProperty("ClassName") === className) {
				return child
			}
		}

		if (recursive) {
			const arrays = [children]

			while (arrays.length) {
				for (const desc of arrays.shift() ?? []) {
					if (desc.getProperty("ClassName") === className) {
						return desc
					}

					if (desc.Children.length) {
						arrays.push(desc.Children)
					}
				}
			}
		}

		return null
	},
}

/** A parsed model's top level instances. */
export class RBXInstanceArray extends Array<RBXInstance> {
	findFirstChild(name: string, recursive = false) {
		return RBXInstanceUtils.findFirstChild(this, name, recursive)
	}
	findFirstChildOfClass(className: string, recursive = false) {
		return RBXInstanceUtils.findFirstChildOfClass(this, className, recursive)
	}
}

interface SharedString {
	md5: Uint8Array | string
	value: string
}

interface BinaryType {
	className: string
	instances: RBXInstance[]
}

export interface BinaryParserState {
	instances: RBXInstance[]
	types: BinaryType[]
	sharedStrings: SharedString[]
	/** Scratch arrays the interleaved readers fill, reused for every chunk. */
	arrays: number[][]
	arrayIndex: number
	result: RBXInstanceArray
	meta: Record<string, string>
}

interface RefWait {
	inst: RBXInstance
	name: string
	ref: string
}

export interface XmlParserState {
	sharedStrings: Record<string, SharedString>
	refWait: RefWait[]
	refs: Record<string, RBXInstance>
	result: RBXInstanceArray
	meta: Record<string, string | null>
}

/** What both formats give: the top level instances and the file's metadata. */
export interface ModelParserState {
	result: RBXInstanceArray
	meta: Record<string, string | null>
}

/** The state, filled once `promise` settles (at once unless parsed with async). */
export type Parsed<S> = S & { promise: Promise<S> }

/** Ms of parsing before the page gets a turn. */
const SLICE = 12

export interface ModelParseParams {
	async?: boolean
	onProgress?: ((progress: number) => void) | null
}

/** Newer uploads only have the Content property. Callers still look up the old names. */
const ContentLegacyNames: Record<string, string[]> = {
	MeshContent: ["MeshId"],
	TextureContent: ["TextureId", "Texture"],
	ColorMapContent: ["ColorMap"],
	NormalMapContent: ["NormalMap"],
	MetalnessMapContent: ["MetalnessMap"],
	RoughnessMapContent: ["RoughnessMap"],
	CageMeshContent: ["CageMeshId"],
	ReferenceMeshContent: ["ReferenceMeshId"],
	ShirtTemplateContent: ["ShirtTemplate"],
	PantsTemplateContent: ["PantsTemplate"],
	AnimationContent: ["AnimationId"],
	BaseTextureContent: ["BaseTextureId"],
	OverlayTextureContent: ["OverlayTextureId"],
	ImageContent: ["Image"],
}

const LegacyContentName: Record<string, string> = {}
for (const [contentName, legacyNames] of Object.entries(ContentLegacyNames)) {
	for (const legacyName of legacyNames) {
		LegacyContentName[legacyName.toLowerCase()] = contentName
	}
}

const contentNames = new Map<string, string | null>()

/** The Content property that replaced the one with this exact name, if any. */
const contentNameOf = (name: string): string | null => {
	let found = contentNames.get(name)

	if (found === undefined) {
		const contentName = LegacyContentName[name.toLowerCase()]
		found = contentName && ContentLegacyNames[contentName]?.includes(name) ? contentName : null
		contentNames.set(name, found)
	}

	return found
}

export const contentUri = (value: unknown): string => {
	if (typeof value === "string") {
		return value
	}

	return typeof value === "object" &&
		value !== null &&
		"SourceType" in value &&
		value.SourceType === ContentSource.Uri &&
		"Uri" in value &&
		typeof value.Uri === "string"
		? value.Uri
		: ""
}

export const isContent = (value: unknown): value is RBXContent => {
	if (!isRecord(value)) {
		return false
	}

	switch (value["SourceType"]) {
		case ContentSource.None:
		case ContentSource.Opaque:
			return true
		case ContentSource.Uri:
			return typeof value["Uri"] === "string"
		case ContentSource.Object:
			return typeof value["Object"] === "number"
		default:
			return false
	}
}

export class RBXInstance {
	// Every property is mirrored onto the instance by name, so any key can hold a value.
	[key: string]: unknown

	declare ClassName: string
	declare Name: string
	declare Parent?: RBXInstance
	declare CFrame?: RBXCFrame
	declare C0?: RBXCFrame
	declare C1?: RBXCFrame
	declare Part0?: RBXInstance
	declare Part1?: RBXInstance
	declare MeshId?: string
	declare TextureId?: string

	Children: RBXInstance[] = []
	Properties: Record<string, RBXProperty> = {}

	constructor(className: string) {
		assert(typeof className === "string", "className is not a string")

		this.setProperty("ClassName", className, "string")
	}

	/** The old name keeps its own value when it has one, else the Content's url. */
	private syncLegacyName(legacyName: string, contentName: string) {
		const legacyValue = this.Properties[legacyName]?.value
		const value = legacyValue || contentUri(this.Properties[contentName]?.value) || legacyValue

		if (value === undefined) {
			delete this[legacyName]
		} else {
			this[legacyName] = value
		}
	}

	setProperty(name: string, value: RBXValue, type: RBXDataType): void
	setProperty(name: string, value: null, type: null): void
	setProperty(name: string, value: RBXValue | null, type: RBXDataType | null) {
		assert(type != null || value == null, "type cant be null")
		assert(type == null || isDataType(type), `invalid type ${type}`)

		const canSet = canMirror(name)

		if (type != null && value != null) {
			this.Properties[name] = { type, value }
			if (canSet) {
				this[name] = value
			}
		} else {
			delete this.Properties[name]
			if (canSet) {
				delete this[name]
			}
		}

		const legacyNames = ContentLegacyNames[name]
		if (legacyNames) {
			for (const legacyName of legacyNames) {
				this.syncLegacyName(legacyName, name)
			}
		} else {
			const contentName = contentNameOf(name)
			if (contentName) {
				this.syncLegacyName(name, contentName)
			}
		}
	}

	getProperty(name: string, caseInsensitive = false): RBXValue | undefined {
		const property =
			this.Properties[name] ||
			(caseInsensitive &&
				Object.entries(this.Properties).find((x) => x[0].toLowerCase() === name.toLowerCase())?.[1])

		const value = property ? property.value : undefined

		if (!value) {
			const contentName = LegacyContentName[name.toLowerCase()]
			if (contentName && (caseInsensitive || ContentLegacyNames[contentName]?.includes(name))) {
				return contentUri(this.Properties[contentName]?.value) || value
			}
		}

		return value
	}

	findFirstChild(name: string, recursive = false) {
		return RBXInstanceUtils.findFirstChild(this, name, recursive)
	}
	findFirstChildOfClass(className: string, recursive = false) {
		return RBXInstanceUtils.findFirstChildOfClass(this, className, recursive)
	}
}

/** False for names the instance itself uses. */
const canMirror = (name: string) =>
	name !== "Children" && name !== "Properties" && !(name in RBXInstance.prototype)

const scratch = (parser: BinaryParserState): number[] => (parser.arrays[parser.arrayIndex++] ??= [])

type PropSlot = RBXValue | null | undefined

const int16be = (x: number) => (((x << 8) | (x >>> 8)) & 0x7fff) - ((x << 8) & 0x8000)

const SECURITY_CAPABILITIES = {
	RunClientScript: 256n,
	RunServerScript: 512n,
	AccessOutsideWrite: 2048n,
	AssetRequire: 65536n,
	LoadString: 131072n,
	ScriptGlobals: 262144n,
	CreateInstances: 524288n,
	Basic: 1048576n,
	Audio: 2097152n,
	DataStore: 4194304n,
	Network: 8388608n,
	Physics: 16777216n,
	UI: 33554432n,
	CSG: 67108864n,
	Chat: 134217728n,
	Animation: 268435456n,
	Avatar: 536870912n,
	Input: 1073741824n,
	Environment: 2147483648n,
	RemoteEvent: 4294967296n,
	LegacySound: 8589934592n,
	Players: 17179869184n,
	CapabilityControl: 34359738368n,
}

const capabilitiesOf = new Map<bigint, Readonly<Record<string, boolean>>>()

/** Shared by every instance with the same value, as nearly all have the same one. */
const securityCapabilities = (value: bigint): Record<string, boolean> => {
	let found = capabilitiesOf.get(value)

	if (!found) {
		found = Object.freeze(
			Object.fromEntries(
				Object.entries(SECURITY_CAPABILITIES).map(([name, bit]) => [name, (value & bit) !== 0n]),
			),
		)
		capabilitiesOf.set(value, found)
	}

	return found
}

// http://www.classy-studios.com/Downloads/RobloxFileSpec.pdf

const RBXBinaryParser = {
	HeaderBytes: [
		0x3c, 0x72, 0x6f, 0x62, 0x6c, 0x6f, 0x78, 0x21, 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
	],
	Faces: [
		[1, 0, 0],
		[0, 1, 0],
		[0, 0, 1],
		[-1, 0, 0],
		[0, -1, 0],
		[0, 0, -1],
	] satisfies RBXVector3[],

	parse(buffer: ArrayBuffer | Uint8Array, params?: ModelParseParams): Parsed<BinaryParserState> {
		const reader = new ByteReader(buffer)

		assert(reader.Match("<roblox"), "[RBXBinaryParser] Not a valid RBXM file")
		assertWarn(
			reader.Match("\x21\x89\xFF\x0D\x0A\x1A\x0A\x00\x00"),
			"[RBXBinaryParser] Header bytes did not match (Did binary format change?)",
		)

		const typeCount = reader.UInt32LE()
		const instanceCount = reader.UInt32LE()
		reader.Jump(8)

		const parser: BinaryParserState = {
			instances: new Array<RBXInstance>(instanceCount),
			types: new Array<BinaryType>(typeCount),
			sharedStrings: [],

			arrays: [],
			arrayIndex: 0,

			result: new RBXInstanceArray(),
			meta: {},
		}

		for (let i = 0; i < 10; i++) {
			parser.arrays.push(new Array<number>(256))
		}

		const chunks: {
			chunkType: string
			comLength: number
			decomLength: number
			dataStartIndex: number
		}[] = []
		let maxChunkSize = 0

		while (true) {
			const chunkType = reader.String(4)

			const comLength = reader.UInt32LE()
			const decomLength = reader.UInt32LE()
			reader.Jump(4) // reserved

			chunks.push({
				chunkType: chunkType,
				comLength: comLength,
				decomLength: decomLength,
				dataStartIndex: reader.GetIndex(),
			})

			if (comLength > 0) {
				assert(reader.GetRemaining() >= comLength, "[RBXBinaryParser] unexpected eof")
				reader.Jump(comLength)

				if (decomLength > maxChunkSize) {
					maxChunkSize = decomLength
				}
			} else {
				assert(reader.GetRemaining() >= decomLength, "[RBXBinaryParser] unexpected eof")
				reader.Jump(decomLength)
			}

			if (chunkType === "END\0") {
				break
			}
		}

		assertWarn(reader.GetRemaining() === 0, "[RBXBinaryParser] unexpected data after END chunk")

		const chunkBuffer = new Uint8Array(maxChunkSize)
		const onProgress = params?.onProgress || null // falsy values to null, so ?.() works
		const isAsync = params?.async

		const promise = (async () => {
			let lastYielded = performance.now()

			onProgress?.(0)
			for (const [i, { chunkType, comLength, decomLength, dataStartIndex }] of chunks.entries()) {
				let data: Uint8Array

				reader.SetIndex(dataStartIndex)

				if (comLength === 0) {
					data = reader.Array(decomLength)
				} else if (reader.PeekUInt32LE() === 0xfd2fb528) {
					data = reader.Zstd(comLength, decomLength, chunkBuffer)
				} else {
					data = reader.LZ4(comLength, decomLength, chunkBuffer)
				}

				const chunkReader = new ByteReader(data)
				parser.arrayIndex = 0

				switch (chunkType) {
					case "INST":
						this.parseINST(parser, chunkReader)
						break
					case "PROP":
						this.parsePROP(parser, chunkReader)
						break
					case "PRNT":
						this.parsePRNT(parser, chunkReader)
						break
					case "SSTR":
						this.parseSSTR(parser, chunkReader)
						break
					case "META":
						this.parseMETA(parser, chunkReader)
						break
					case "END\0":
						break
					default:
						console.warn(`[RBXBinaryParser] Unknown chunk '${chunkType}'`)
				}

				if (isAsync && performance.now() > lastYielded + SLICE) {
					onProgress?.(i / chunks.length)
					await yieldToMain()
					lastYielded = performance.now()
				}
			}
			onProgress?.(1)

			return parser
		})()

		return Object.assign(parser, { promise })
	},

	parseMETA(parser: BinaryParserState, chunk: ByteReader) {
		const count = chunk.UInt32LE()

		for (let i = 0; i < count; i++) {
			const key = chunk.String(chunk.UInt32LE())
			const value = chunk.String(chunk.UInt32LE())
			parser.meta[key] = value
		}

		assertWarn(chunk.GetRemaining() === 0, "[RBXBinaryParser] META chunk has extra data")
	},

	parseSSTR(parser: BinaryParserState, chunk: ByteReader) {
		const version = chunk.UInt32LE()

		if (version === 0) {
			const count = chunk.UInt32LE()

			for (let i = 0; i < count; i++) {
				const md5 = chunk.Array(16)
				const length = chunk.UInt32LE()
				const value = chunk.String(length)

				parser.sharedStrings[i] = { md5, value }
			}

			assertWarn(chunk.GetRemaining() === 0, "[RBXBinaryParser] SSTR chunk has extra data")
		} else {
			console.warn(`[RBXBinaryParser] unknown SSTR version ${version}`)
		}
	},

	parseINST(parser: BinaryParserState, chunk: ByteReader) {
		const typeId = chunk.UInt32LE()
		const className = chunk.String(chunk.UInt32LE())
		const isService = chunk.UInt8()
		const count = chunk.UInt32LE()

		const type: BinaryType = {
			className: className,
			instances: [],
		}

		parser.types[typeId] = type

		const instanceIds = chunk.RBXInterleavedInt32(count, scratch(parser))
		let instanceId = 0

		for (let i = 0; i < count; i++) {
			const inst = new RBXInstance(className)
			type.instances.push(inst)

			instanceId += instanceIds[i] ?? 0
			parser.instances[instanceId] = inst
		}

		if (isService) {
			let valid = false

			if (isService === 1 && chunk.GetRemaining() === count) {
				valid = true

				for (let i = 0; i < count; i++) {
					if (chunk[chunk.index + i] !== 1) {
						valid = false
						break
					}
				}
			}

			if (valid) {
				chunk.Jump(count)
			} else {
				console.warn(
					`[RBXBinaryParser] INST chunk ${className}(${count}) isService=${isService} has unexpected trailing data`,
				)
			}
		}

		assertWarn(
			chunk.GetRemaining() === 0,
			`[RBXBinaryParser] INST chunk ${className}(${count}) isService=${isService} has extra data ${chunk.GetRemaining()}`,
		)
	},

	parsePROP(parser: BinaryParserState, chunk: ByteReader) {
		const type = must(parser.types[chunk.UInt32LE()], "[RBXBinaryParser] PROP chunk's type")
		const name = chunk.String(chunk.UInt32LE())

		assert(chunk.GetRemaining() > 0, "[RBXBinaryParser] PROP chunk is empty??")

		const count = type.instances.length
		const parseProperties = (values: PropSlot[]): [PropSlot[], RBXDataType] => {
			// The interleaved readers fill the same scratch array with numbers before they become values.
			const numbers = values as number[]
			const bigints = values as bigint[]

			const typeIndex = chunk.UInt8()
			const typeName = RBXDataTypes[typeIndex] || "Unknown"
			let valueType: RBXDataType = typeName

			switch (typeName) {
				case "string":
					for (let i = 0; i < count; i++) {
						values[i] = chunk.String(chunk.UInt32LE())
					}
					break
				case "bool":
					for (let i = 0; i < count; i++) {
						values[i] = chunk.UInt8() !== 0
					}
					break
				case "int":
					chunk.RBXInterleavedInt32(count, numbers)
					break
				case "float":
					chunk.RBXInterleavedFloat(count, numbers)
					break
				case "double":
					for (let i = 0; i < count; i++) {
						values[i] = chunk.DoubleLE()
					}
					break
				case "UDim": {
					const scale = chunk.RBXInterleavedFloat(count, scratch(parser))
					const offset = chunk.RBXInterleavedInt32(count, scratch(parser))
					for (let i = 0; i < count; i++) {
						values[i] = [scale[i] ?? 0, offset[i] ?? 0]
					}
					break
				}
				case "UDim2": {
					const scaleX = chunk.RBXInterleavedFloat(count, scratch(parser))
					const scaleY = chunk.RBXInterleavedFloat(count, scratch(parser))
					const offsetX = chunk.RBXInterleavedInt32(count, scratch(parser))
					const offsetY = chunk.RBXInterleavedInt32(count, scratch(parser))
					for (let i = 0; i < count; i++) {
						values[i] = [
							[scaleX[i] ?? 0, offsetX[i] ?? 0],
							[scaleY[i] ?? 0, offsetY[i] ?? 0],
						]
					}
					break
				}
				case "Ray": {
					for (let i = 0; i < count; i++) {
						values[i] = [
							[chunk.FloatLE(), chunk.FloatLE(), chunk.FloatLE()],
							[chunk.FloatLE(), chunk.FloatLE(), chunk.FloatLE()],
						]
					}
					break
				}
				case "Faces":
					for (let i = 0; i < count; i++) {
						const data = chunk.UInt8()

						values[i] = {
							Right: !!(data & 1),
							Top: !!(data & 2),
							Back: !!(data & 4),
							Left: !!(data & 8),
							Bottom: !!(data & 16),
							Front: !!(data & 32),
						}
					}
					break
				case "Axes":
					for (let i = 0; i < count; i++) {
						const data = chunk.UInt8()

						values[i] = {
							X: !!(data & 1),
							Y: !!(data & 2),
							Z: !!(data & 4),
						}
					}
					break
				case "BrickColor":
					chunk.RBXInterleavedUInt32(count, numbers)
					break
				case "Color3": {
					const r = chunk.RBXInterleavedFloat(count, scratch(parser))
					const g = chunk.RBXInterleavedFloat(count, scratch(parser))
					const b = chunk.RBXInterleavedFloat(count, scratch(parser))

					for (let i = 0; i < count; i++) {
						values[i] = [r[i] ?? 0, g[i] ?? 0, b[i] ?? 0]
					}
					break
				}
				case "Vector2": {
					const vecX = chunk.RBXInterleavedFloat(count, scratch(parser))
					const vecY = chunk.RBXInterleavedFloat(count, scratch(parser))
					for (let i = 0; i < count; i++) {
						values[i] = [vecX[i] ?? 0, vecY[i] ?? 0]
					}
					break
				}
				case "Vector3": {
					const vecX = chunk.RBXInterleavedFloat(count, scratch(parser))
					const vecY = chunk.RBXInterleavedFloat(count, scratch(parser))
					const vecZ = chunk.RBXInterleavedFloat(count, scratch(parser))
					for (let i = 0; i < count; i++) {
						values[i] = [vecX[i] ?? 0, vecY[i] ?? 0, vecZ[i] ?? 0]
					}
					break
				}
				case "Vector2int16": {
					// A guess, as no known file uses this type.
					const vecX = chunk.RBXInterleavedUInt16(count, scratch(parser))
					const vecY = chunk.RBXInterleavedUInt16(count, scratch(parser))

					for (let i = 0; i < count; i++) {
						values[i] = [int16be(vecX[i] ?? 0), int16be(vecY[i] ?? 0)]
					}
					break
				}
				case "Vector3int16": {
					const vecX = chunk.RBXInterleavedUInt16(count, scratch(parser))
					const vecY = chunk.RBXInterleavedUInt16(count, scratch(parser))
					const vecZ = chunk.RBXInterleavedUInt16(count, scratch(parser))

					for (let i = 0; i < count; i++) {
						values[i] = [int16be(vecX[i] ?? 0), int16be(vecY[i] ?? 0), int16be(vecZ[i] ?? 0)]
					}
					break
				}
				case "CFrame": {
					const frames: RBXCFrame[] = []

					for (let vi = 0; vi < count; vi++) {
						const value: RBXCFrame = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]
						const type = chunk.UInt8()

						frames.push(value)
						values[vi] = value

						if (type !== 0) {
							const right = must(
								this.Faces[Math.floor((type - 1) / 6)],
								"[RBXBinaryParser] CFrame face",
							)
							const up = must(
								this.Faces[Math.floor(type - 1) % 6],
								"[RBXBinaryParser] CFrame face",
							)

							value[3] = right[0]
							value[4] = up[0]
							value[5] = right[1] * up[2] - up[1] * right[2]
							value[6] = right[1]
							value[7] = up[1]
							value[8] = right[2] * up[0] - up[2] * right[0]
							value[9] = right[2]
							value[10] = up[2]
							value[11] = right[0] * up[1] - up[0] * right[1]
						} else {
							for (let i = 3; i < 12; i++) {
								value[i] = chunk.FloatLE()
							}
						}
					}

					const vecX = chunk.RBXInterleavedFloat(count, scratch(parser))
					const vecY = chunk.RBXInterleavedFloat(count, scratch(parser))
					const vecZ = chunk.RBXInterleavedFloat(count, scratch(parser))
					frames.forEach((frame, i) => {
						frame[0] = vecX[i] ?? 0
						frame[1] = vecY[i] ?? 0
						frame[2] = vecZ[i] ?? 0
					})
					break
				}
				case "Enum":
					chunk.RBXInterleavedUInt32(count, numbers)
					break
				case "Instance": {
					const refIds = chunk.RBXInterleavedInt32(count, scratch(parser))

					let refId = 0
					for (let i = 0; i < count; i++) {
						refId += refIds[i] ?? 0
						// -1 is a nil reference.
						values[i] = parser.instances[refId]
					}
					break
				}
				case "NumberSequence": {
					for (let i = 0; i < count; i++) {
						const length = chunk.UInt32LE()
						const sequence: RBXNumberKey[] = []

						for (let j = 0; j < length; j++) {
							sequence.push({
								Time: chunk.FloatLE(),
								Value: chunk.FloatLE(),
								Envelope: chunk.FloatLE(),
							})
						}

						values[i] = sequence
					}
					break
				}
				case "ColorSequence":
					for (let i = 0; i < count; i++) {
						const length = chunk.UInt32LE()
						const sequence: RBXColorKey[] = []

						for (let j = 0; j < length; j++) {
							sequence.push({
								Time: chunk.FloatLE(),
								Value: [chunk.FloatLE(), chunk.FloatLE(), chunk.FloatLE()],
							})

							chunk.FloatLE() // Unused, possibly the envelope.
						}

						values[i] = sequence
					}
					break
				case "NumberRange":
					for (let i = 0; i < count; i++) {
						values[i] = [chunk.FloatLE(), chunk.FloatLE()]
					}
					break
				case "Rect2D": {
					const x0 = chunk.RBXInterleavedFloat(count, scratch(parser))
					const y0 = chunk.RBXInterleavedFloat(count, scratch(parser))
					const x1 = chunk.RBXInterleavedFloat(count, scratch(parser))
					const y1 = chunk.RBXInterleavedFloat(count, scratch(parser))

					for (let i = 0; i < count; i++) {
						values[i] = [
							[x0[i] ?? 0, y0[i] ?? 0],
							[x1[i] ?? 0, y1[i] ?? 0],
						]
					}
					break
				}
				case "PhysicalProperties":
					for (let i = 0; i < count; i++) {
						const byte = chunk.UInt8()

						if (byte === 0 || byte === 2) {
							values[i] = false
						} else if (byte === 1 || byte === 3) {
							values[i] = {
								Density: chunk.FloatLE(),
								Friction: chunk.FloatLE(),
								Elasticity: chunk.FloatLE(),
								FrictionWeight: chunk.FloatLE(),
								ElasticityWeight: chunk.FloatLE(),
								AcousticAbsorption: byte & 2 ? chunk.FloatLE() : 1,
							}
						} else {
							console.warn(`[RBXBinaryParser] Unknown PhysicalProperties format ${byte}`)
							values[i] = false
						}
					}
					break
				case "Color3uint8": {
					const rgbs = chunk.Array(count * 3)

					for (let i = 0; i < count; i++) {
						values[i] = [
							(rgbs[i] ?? 0) / 255,
							(rgbs[i + count] ?? 0) / 255,
							(rgbs[i + count * 2] ?? 0) / 255,
						]
					}

					valueType = "Color3"
					break
				}
				case "Font":
					for (let i = 0; i < count; i++) {
						values[i] = {
							Family: chunk.String(chunk.UInt32LE()),
							Weight: chunk.UInt16LE(),
							Style: chunk.UInt8(),
							CachedFaceId: chunk.String(chunk.UInt32LE()),
						}
					}
					break
				case "int64":
					chunk.RBXInterleavedInt64(count, bigints)
					break
				case "SecurityCapabilities":
					chunk.RBXInterleavedInt64(count, bigints)

					for (let i = 0; i < count; i++) {
						values[i] = securityCapabilities(bigints[i] ?? 0n)
					}

					break
				case "SharedString":
					chunk.RBXInterleavedUInt32(count, numbers)
					for (let i = 0; i < count; i++) {
						values[i] = must(
							parser.sharedStrings[numbers[i] ?? -1],
							"[RBXBinaryParser] SharedString index",
						).value
					}
					valueType = "string"
					break
				case "Optional": {
					;[, valueType] = parseProperties(values)

					const [mask] = parseProperties(scratch(parser))

					for (let i = 0; i < count; i++) {
						if (!mask[i]) {
							values[i] = null
						}
					}
					break
				}
				case "UniqueId": {
					const bytes = chunk.Array(count * 16)

					for (let i = 0; i < count; i++) {
						let result = ""

						for (let j = 0; j < 16; j++) {
							const byte = bytes[j * count + i] ?? 0
							result += ("0" + byte.toString(16)).slice(-2)
						}

						values[i] = result
					}
					break
				}
				case "Content": {
					const sourceTypes = chunk.RBXInterleavedInt32(count, scratch(parser))

					const numUris = chunk.UInt32LE()
					const uris: string[] = []

					for (let i = 0; i < numUris; i++) {
						uris[i] = chunk.String(chunk.UInt32LE())
					}

					const numObjects = chunk.UInt32LE()
					const objects = chunk.RBXInterleavedInt32(numObjects, scratch(parser))

					const numObjectsExternal = chunk.UInt32LE()
					chunk.RBXInterleavedInt32(numObjectsExternal, scratch(parser))

					let uriCounter = 0
					let objectCounter = 0
					// Referents are stored as differences, as in Instance properties.
					let objectRef = 0

					for (let i = 0; i < count; i++) {
						switch (sourceTypes[i]) {
							case ContentSource.Uri:
								values[i] = { SourceType: ContentSource.Uri, Uri: uris[uriCounter++] ?? "" }
								break
							case ContentSource.Object:
								objectRef += objects[objectCounter++] ?? 0
								values[i] = { SourceType: ContentSource.Object, Object: objectRef }
								break
							case ContentSource.Opaque:
								values[i] = { SourceType: ContentSource.Opaque }
								break
							default:
								// A source newer than this parser reads as None.
								values[i] = { SourceType: ContentSource.None }
						}
					}

					break
				}
				case "Quaternion": // Possibly unused.
				default:
					if (!typeName) {
						console.warn(
							`[RBXBinaryParser] Unknown dataType 0x${typeIndex.toString(16).toUpperCase()} (${typeIndex}) for ${type.className}.${name}`,
						)
					} else {
						console.warn(
							`[RBXBinaryParser] Unimplemented dataType ${typeIndex} '${typeName}' for ${type.className}.${name}`,
						)
					}

					for (let i = 0; i < count; i++) {
						values[i] = `<${typeName}>`
					}
					break
			}

			return [values, valueType]
		}

		const [values, valueType] = parseProperties(scratch(parser))

		// A name with no Content counterpart needs none of setProperty's checks past the first.
		const plain = canMirror(name) && !ContentLegacyNames[name] && !contentNameOf(name)

		type.instances.forEach((inst, i) => {
			const value = values[i]

			if (value == null) {
				return
			}

			if (plain) {
				inst.Properties[name] = { type: valueType, value }
				inst[name] = value
			} else {
				inst.setProperty(name, value, valueType)
			}
		})

		assertWarn(
			chunk.GetRemaining() === 0,
			`[RBXBinaryParser] PROP ${type.className}.${name}(${count}) valueType=${valueType} has extra data ${chunk.GetRemaining()}`,
		)
	},

	parsePRNT(parser: BinaryParserState, chunk: ByteReader) {
		chunk.UInt8()
		const count = chunk.UInt32LE()

		const childIds = chunk.RBXInterleavedInt32(count, scratch(parser))
		const parentIds = chunk.RBXInterleavedInt32(count, scratch(parser))

		let childId = 0
		let parentId = 0
		for (let i = 0; i < count; i++) {
			childId += childIds[i] ?? 0
			parentId += parentIds[i] ?? 0

			const child = must(parser.instances[childId], "[RBXBinaryParser] PRNT child")
			if (parentId >= 0) {
				const parent = must(parser.instances[parentId], "[RBXBinaryParser] PRNT parent")

				child.setProperty("Parent", parent, "Instance")
				parent.Children.push(child)
			} else {
				parser.result.push(child)
			}
		}

		assertWarn(chunk.GetRemaining() === 0, "[RBXBinaryParser] PRNT chunk has extra data")
	},
}

interface XmlTree {
	node: Element
	children: Record<string, XmlTree>
}

/** An element's children by name, all the way down. */
const xmlTree = (node: Element): XmlTree => {
	const children: Record<string, XmlTree> = {}

	for (const child of node.children) {
		children[child.nodeName] = xmlTree(child)
	}

	return { node, children }
}

const xmlText = <D>(node: XmlTree | Element | undefined, def: D): string | D =>
	(node ? (node instanceof Node ? node : node.node).childNodes[0]?.nodeValue : null) ?? def

const RBXXmlParser = {
	escapeXml(value: string) {
		return value
			.replace(/&amp;/g, "&amp;&amp;")
			.replace(/&#((?!0?0?38;)\d{1,4}|(?!0?0?26;)x[0-9a-fA-F]{1,4});/g, "&amp;#$1;")
	},

	unescapeXml(value: string) {
		return value
			.replace(
				/(?<!&)((?:&{2})*)&#(\d{1,4}|x[0-9a-fA-F]{1,4});/g,
				(_: string, prefix: string, inner: string) => {
					const byte = inner[0] === "x" ? parseInt(inner.slice(1), 16) : parseInt(inner, 10)
					return `${prefix}${String.fromCharCode(byte)}`
				},
			)
			.replace(/&&/g, "&")
	},

	parse(buffer: ArrayBuffer | Uint8Array, _params?: ModelParseParams): Parsed<XmlParserState> {
		const xml = new DOMParser().parseFromString(
			this.escapeXml(bufferToString(buffer)),
			"text/xml",
		).documentElement

		const parser: XmlParserState = {
			sharedStrings: {},
			refWait: [],
			refs: {},

			result: new RBXInstanceArray(),
			meta: {},
		}

		// Parsed now, like the binary parser. A failure rejects the promise.
		try {
			for (const child of xml.children) {
				switch (child.nodeName) {
					case "Item":
						parser.result.push(this.parseItem(parser, child))
						break
					case "SharedStrings":
						this.parseSharedStrings(parser, child)
						break
					case "Meta":
						parser.meta[child.attributes.getNamedItem("name")?.value ?? ""] = child.textContent
						break
					case "External":
						break
					default:
						console.warn(`[RBXXmlParser] unknown node ${child.nodeName}`)
				}
			}
		} catch (err) {
			return Object.assign(parser, { promise: Promise.reject<XmlParserState>(err) })
		}

		return Object.assign(parser, { promise: Promise.resolve(parser) })
	},

	parseSharedStrings(parser: XmlParserState, sharedStrings: Element) {
		for (const child of Object.values(sharedStrings.children)) {
			if (child.nodeName !== "SharedString") {
				continue
			}
			const md5 = child.getAttribute("md5") ?? ""
			let value: string | undefined

			try {
				value = window.atob((child.textContent ?? "").trim())
			} catch (ex) {
				console.error(ex)
			}

			if (typeof md5 === "string" && typeof value === "string") {
				parser.sharedStrings[md5] = { md5, value }
			}
		}
	},

	parseItem(parser: XmlParserState, node: Element): RBXInstance {
		const inst = new RBXInstance(node.className)
		const referent = node.getAttribute("referent")

		if (referent) {
			parser.refs[referent] = inst

			parser.refWait = parser.refWait.filter((wait) => {
				if (wait.ref !== referent) {
					return true
				}
				wait.inst.setProperty(wait.name, inst, "Instance")
				return false
			})
		}

		for (const childNode of node.children) {
			switch (childNode.nodeName) {
				case "Item": {
					const child = this.parseItem(parser, childNode)
					child.setProperty("Parent", inst, "Instance")
					inst.Children.push(child)
					break
				}
				case "Properties":
					this.parseProperties(parser, inst, childNode)
					break
			}
		}

		return inst
	},

	parseProperties(parser: XmlParserState, inst: RBXInstance, targetNode: Element) {
		for (const propNode of targetNode.children) {
			const name = propNode.attributes.getNamedItem("name")?.value ?? ""

			const children = xmlTree(propNode)
			const value = xmlText(propNode, "")
			const field = <D extends string | number | null>(key: string, def: D) =>
				xmlText(children.children[key], def)

			switch (propNode.nodeName) {
				case "string":
				case "ProtectedString":
				case "BinaryString":
					inst.setProperty(name, this.unescapeXml(value), "string")
					break
				case "Content":
					inst.setProperty(
						name,
						this.unescapeXml(xmlText(children.children["url"] ?? children.children["uri"], "")),
						"string",
					)
					break
				case "double":
					inst.setProperty(name, +value, "double")
					break
				case "float":
					inst.setProperty(name, +value, "float")
					break
				case "int":
					inst.setProperty(name, +value, "int")
					break
				case "int64":
					inst.setProperty(name, BigInt(value), "int64")
					break
				case "bool":
					inst.setProperty(name, value === "true", "bool")
					break
				case "token":
					inst.setProperty(name, +value, "Enum")
					break
				case "Color3": {
					// Older files write a colour as one number, packed as ARGB.
					if (!children.children["R"] && /^\d+$/.test(value.trim())) {
						const packed = Number(value.trim()) >>> 0
						inst.setProperty(
							name,
							[
								((packed >>> 16) & 255) / 255,
								((packed >>> 8) & 255) / 255,
								(packed & 255) / 255,
							],
							"Color3",
						)
						break
					}

					inst.setProperty(name, [+field("R", 0), +field("G", 0), +field("B", 0)], "Color3")
					break
				}
				case "Color3uint8":
					inst.setProperty(
						name,
						[((+value >>> 16) & 255) / 255, ((+value >>> 8) & 255) / 255, (+value & 255) / 255],
						"Color3",
					)
					break
				case "OptionalCoordinateFrame":
					const target = children.children["CFrame"]

					if (target) {
						const part = (key: string) => +xmlText(target.children[key], 0)

						inst.setProperty(
							name,
							[
								part("X"),
								part("Y"),
								part("Z"),
								part("R00"),
								part("R01"),
								part("R02"),
								part("R10"),
								part("R11"),
								part("R12"),
								part("R20"),
								part("R21"),
								part("R22"),
							],
							"CFrame",
						)
					}
					break
				case "CoordinateFrame":
					inst.setProperty(
						name,
						[
							+field("X", 0),
							+field("Y", 0),
							+field("Z", 0),
							+field("R00", 0),
							+field("R01", 0),
							+field("R02", 0),
							+field("R10", 0),
							+field("R11", 0),
							+field("R12", 0),
							+field("R20", 0),
							+field("R21", 0),
							+field("R22", 0),
						],
						"CFrame",
					)
					break
				case "Vector2":
					inst.setProperty(name, [+field("X", 0), +field("Y", 0)], "Vector2")
					break
				case "Vector2int16":
					inst.setProperty(name, [+field("X", 0), +field("Y", 0)], "Vector2int16")
					break
				case "Vector3":
					inst.setProperty(name, [+field("X", 0), +field("Y", 0), +field("Z", 0)], "Vector3")
					break
				case "Vector3int16":
					inst.setProperty(name, [+field("X", 0), +field("Y", 0), +field("Z", 0)], "Vector3int16")
					break
				case "UDim":
					inst.setProperty(name, [+field("S", 0), +field("O", 0)], "UDim")
					break
				case "UDim2":
					inst.setProperty(
						name,
						[
							[+field("XS", 0), +field("XO", 0)],
							[+field("YS", 0), +field("YO", 0)],
						],
						"UDim2",
					)
					break
				case "Rect2D":
					inst.setProperty(
						name,
						[
							[
								+xmlText(children.children["min"]?.children["X"], 0),
								+xmlText(children.children["min"]?.children["Y"], 0),
							],
							[
								+xmlText(children.children["max"]?.children["X"], 0),
								+xmlText(children.children["max"]?.children["Y"], 0),
							],
						],
						"Rect2D",
					)
					break
				// Flat numbers: time, value, envelope. For colours time, r, g, b and an unused 0.
				case "NumberSequence": {
					const numbers = value.trim().split(/\s+/).map(Number)
					const sequence: RBXNumberKey[] = []

					for (let i = 0; i + 2 < numbers.length; i += 3) {
						sequence.push({
							Time: numbers[i] ?? 0,
							Value: numbers[i + 1] ?? 0,
							Envelope: numbers[i + 2] ?? 0,
						})
					}

					inst.setProperty(name, sequence, "NumberSequence")
					break
				}
				case "ColorSequence": {
					const numbers = value.trim().split(/\s+/).map(Number)
					const sequence: RBXColorKey[] = []

					for (let i = 0; i + 3 < numbers.length; i += 5) {
						sequence.push({
							Time: numbers[i] ?? 0,
							Value: [numbers[i + 1] ?? 0, numbers[i + 2] ?? 0, numbers[i + 3] ?? 0],
						})
					}

					inst.setProperty(name, sequence, "ColorSequence")
					break
				}
				case "NumberRange": {
					const [min = 0, max = min] = value.trim().split(/\s+/).map(Number)
					inst.setProperty(name, [min, max], "NumberRange")
					break
				}
				case "PhysicalProperties":
					if (field("CustomPhysics", null) === "true") {
						inst.setProperty(
							name,
							{
								Density: +field("Density", 1),
								Friction: +field("Friction", 0),
								Elasticity: +field("Elasticity", 0),
								FrictionWeight: +field("FrictionWeight", 1),
								ElasticityWeight: +field("ElasticityWeight", 1),
							},
							"PhysicalProperties",
						)
					} else {
						inst.setProperty(name, false, "PhysicalProperties")
					}
					break
				case "Font":
					inst.setProperty(
						name,
						{
							Family: field("Family", ""),
							Weight: +field("Weight", 500),
							Style: +field("Style", 0),
							CachedFaceId: field("CachedFaceId", ""),
						},
						"Font",
					)
					break
				case "Ref": {
					const ref = parser.refs[value]

					if (ref) {
						inst.setProperty(name, ref, "Instance")
					} else {
						parser.refWait.push({ inst, name, ref: value })
					}
					break
				}
				case "SharedString":
					inst.setProperty(
						name,
						must(parser.sharedStrings[value], "[RBXXmlParser] SharedString").value,
						"string",
					)
					break
				case "SecurityCapabilities":
					inst.setProperty(name, securityCapabilities(BigInt(value)), "SecurityCapabilities")
					break
				case "UniqueId":
					inst.setProperty(name, value, "UniqueId")
					break
				default:
					console.warn(
						`[ParseRBXXml] Unknown dataType ${propNode.nodeName} for ${inst.ClassName}.${name}`,
						propNode.textContent,
					)
			}
		}
	},
}

export const RBXModelParser = {
	parse(buffer: ArrayBuffer | Uint8Array, params?: ModelParseParams): Parsed<ModelParserState> {
		const reader = new ByteReader(buffer)
		assert(reader.String(7) === "<roblox", "Not a valid RBXM file")

		if (reader.Byte() === 0x21) {
			return RBXBinaryParser.parse(buffer, params)
		}

		return RBXXmlParser.parse(buffer, params)
	},
}
