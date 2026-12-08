import * as THREE from "three"
import { AssetCache } from "@/engine/AssetCache"
import { clientPath, loadClientFile } from "@/engine/ClientContent"
import {
	type DdsColour,
	type DdsImage,
	ddsTexture,
	decodeDds,
	looksPremultiplied,
	parseDds,
} from "@/engine/Dds"
import { must } from "@/util"
import { imageTexture } from "@/engine/imageTexture"
import type { RBXCFrame } from "@/engine/Parser/ModelParser"
import { isRecord } from "@/api/check"

// Fire, Sparkles and Smoke, the older effects, become emitters shaped like them.

type Sequence = Array<{ Time: number; Value: number; Envelope?: number }>
type ColorSequence = Array<{ Time: number; Value: [number, number, number] }>
type Range = [number, number]

export interface EmitterSource {
	kind: "particles"
	/** Where it sits in the Handle's space. */
	local: THREE.Matrix4
	/** The Handle's size, for one emitting from the part rather than a point. */
	box: [number, number, number] | null
	rate: number
	lifetime: Range
	speed: Range
	spread: [number, number]
	direction: THREE.Vector3
	acceleration: THREE.Vector3
	drag: number
	size: Sequence
	transparency: Sequence
	color: ColorSequence
	rotation: Range
	rotSpeed: Range
	texture: string | null
	/** What shows without a texture: a soft dot, or Sparkles' star. */
	glyph: "dot" | "star"
	/** LightEmission: 0 blends normally, 1 adds its colour. */
	emission: number
	/** Brightness as far as LightInfluence lets it count. */
	brightness: number
	/** ParticleOrientation: facing the camera, upright, along or across the motion. */
	orientation: number
	zOffset: number
	squash: Sequence | null
	locked: boolean
	timeScale: number
	/** Cells per side of a flipbook texture, 1 for none. */
	grid: number
	flipbookFps: Range
	flipbookStartRandom: boolean
	/** FlipbookMode: Loop, OneShot, PingPong, Random. */
	flipbookMode: number
	/** ParticleEmitterShape: Box, Sphere, Cylinder, Disc. Only for an emitter on the part. */
	shape: number
	/** Emitting from the whole shape, or only its outside. */
	surface: boolean
	/** ParticleEmitterShapeInOut: Outward, Inward, InAndOut. */
	inOut: number
	partial: number
}

interface LightSource {
	kind: "light"
	type: "point" | "spot"
	local: THREE.Matrix4
	color: THREE.Color
	brightness: number
	range: number
	angle: number
	direction: THREE.Vector3
}

/** What beams and trails share: a textured strip between two attachments. */
interface RibbonSource {
	/** The two attachments, in the Handle's space. */
	from: THREE.Matrix4
	to: THREE.Matrix4
	faceCamera: boolean
	texture: string | null
	textureLength: number
	/** TextureMode: Stretch, Wrap, Static. */
	textureMode: number
	color: ColorSequence
	transparency: Sequence
	emission: number
	brightness: number
	zOffset: number
}

interface BeamSource extends RibbonSource {
	kind: "beam"
	curve: [number, number]
	width: [number, number]
	segments: number
	textureSpeed: number
}

interface TrailSource extends RibbonSource {
	kind: "trail"
	lifetime: number
	minLength: number
	maxLength: number
	widthScale: Sequence
}

export type EffectSource = EmitterSource | LightSource | BeamSource | TrailSource

// Roblox's NormalId: Right, Top, Back, Left, Bottom, Front.
const NORMALS = [
	new THREE.Vector3(1, 0, 0),
	new THREE.Vector3(0, 1, 0),
	new THREE.Vector3(0, 0, 1),
	new THREE.Vector3(-1, 0, 0),
	new THREE.Vector3(0, -1, 0),
	new THREE.Vector3(0, 0, -1),
] as const

// Roblox's pictures show no more than about this many particles a second from one emitter, however high its Rate.
const MAX_RATE = 100

const lit = (brightness: number, influence: number) => {
	const k = Math.min(1, Math.max(0, influence))
	return brightness * (1 - k) + k
}

/** An instance as the model parser gives it: its properties as fields, and its children. */
type Inst = { readonly [name: string]: unknown; readonly Children?: readonly object[] }

const view = (inst: object) => inst as Inst

const childrenOf = (inst: Inst): readonly Inst[] => (inst.Children ?? []).map(view)

/** value[index] of a list property, as the files keep Vector2 and NumberRange. */
const item = (value: unknown, index: number): unknown => (Array.isArray(value) ? value[index] : undefined)

const range = (value: unknown, fallback: Range): Range =>
	Array.isArray(value) && value.length === 2 ? [Number(value[0]), Number(value[1])] : fallback

const isNumber = (value: unknown): value is number => typeof value === "number"

const isPoint = (point: unknown): point is Sequence[number] =>
	isRecord(point) &&
	isNumber(point["Time"]) &&
	isNumber(point["Value"]) &&
	(point["Envelope"] === undefined || isNumber(point["Envelope"]))

const isColorPoint = (point: unknown): point is ColorSequence[number] =>
	isRecord(point) &&
	isNumber(point["Time"]) &&
	Array.isArray(point["Value"]) &&
	point["Value"].length === 3 &&
	point["Value"].every(isNumber)

const isCFrame = (value: unknown): value is RBXCFrame =>
	Array.isArray(value) && value.length === 12 && value.every(isNumber)

const points = (value: unknown): Sequence | null =>
	Array.isArray(value) && value.length > 0 && value.every(isPoint) ? value : null

const sequence = (value: unknown, fallback: number): Sequence =>
	points(value) ?? [
		{ Time: 0, Value: fallback },
		{ Time: 1, Value: fallback },
	]

const color3 = (value: unknown, fallback: [number, number, number] = [1, 1, 1]): [number, number, number] =>
	Array.isArray(value) && value.length === 3
		? [Number(value[0]), Number(value[1]), Number(value[2])]
		: fallback

const flat = (rgb: [number, number, number]): ColorSequence => [
	{ Time: 0, Value: rgb },
	{ Time: 1, Value: rgb },
]

const colorSequence = (value: unknown): ColorSequence =>
	Array.isArray(value) && value.length > 0 && value.every(isColorPoint) ? value : flat([1, 1, 1])

const cframe = (value: unknown) => {
	const matrix = new THREE.Matrix4()

	if (isCFrame(value)) {
		const [x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22] = value
		matrix.set(r00, r01, r02, x, r10, r11, r12, y, r20, r21, r22, z, 0, 0, 0, 1)
	}

	return matrix
}

const textureUrl = (value: unknown) =>
	typeof value === "string" && value && AssetCache.isValidAssetUrl(value) ? value : null

const FIRE_TEXTURE = "rbxasset://textures/particles/fire_main.dds"
const SMOKE_TEXTURE = "rbxasset://textures/particles/smoke_main.dds"
const SPARKLES_TEXTURE = "rbxasset://textures/particles/sparkles_main.dds"

// Whether the GPU reads S3TC, as the first renderer to draw an emitter says.
let s3tc: boolean | null = null

/** A client file's path, lowercase with forward slashes, as rbxasset:// urls may vary. */
const pathOf = (url: string) => clientPath(url)?.join("/") ?? ""

// In Roblox's pictures these take their colour from the effect alone. The texture only shapes them.
const ALPHA_ONLY = new Set([pathOf(SMOKE_TEXTURE), "textures/particles/fire_sparks_main.dds"])
// Unlike the flames, these are saved with plain alpha, and so are their published copies.
const STRAIGHT_COPIES = new Set([pathOf(SMOKE_TEXTURE), pathOf(SPARKLES_TEXTURE)])
const colours = new Map<string, DdsColour>()

const clientColour = (path: string, dds: DdsImage): DdsColour => {
	let colour = colours.get(path)

	if (!colour) {
		const top = decodeDds(dds.format, must(dds.levels[0], "dds level"))
		colour = ALPHA_ONLY.has(path) ? "alpha" : looksPremultiplied(top) ? "premultiplied" : "straight"
		colours.set(path, colour)
	}

	return colour
}

/** A client DDS, or an image. Roblox's DDS files say themselves whether their colour is already multiplied by alpha. */
const loadTexture = async (url: string): Promise<THREE.Texture | null> => {
	const path = pathOf(url)
	const clientDds = path.endsWith(".dds")
	const buffer = clientDds ? await loadClientFile(url) : null
	const dds = buffer && parseDds(buffer)

	if (dds) {
		return ddsTexture(dds, clientColour(path, dds), s3tc === true)
	}

	// Without the client's CDN, a DDS falls back to its published copy.
	const img = await AssetCache.loadImage(true, url)

	if (!img) {
		return null
	}

	const texture = imageTexture(img)
	texture.premultiplyAlpha = !clientDds || STRAIGHT_COPIES.has(path)
	return texture
}

/** A NormalId property as a direction. */
const normal = (value: unknown, fallback: 1 | 5) =>
	(NORMALS[Number(value ?? fallback)] ?? NORMALS[fallback]).clone()

/** Null for an attachment outside the Handle, which can't be followed. */
const attachmentIn = (handle: Inst, value: unknown) => {
	const attachment = typeof value === "object" && value !== null ? view(value) : null
	return attachment?.["ClassName"] === "Attachment" && attachment["Parent"] === handle
		? cframe(attachment["CFrame"])
		: null
}

const ribbon = (inst: Inst, handle: Inst): RibbonSource | null => {
	const from = attachmentIn(handle, inst["Attachment0"])
	const to = attachmentIn(handle, inst["Attachment1"])

	if (!from || !to) {
		return null
	}

	return {
		from,
		to,
		faceCamera: !!inst["FaceCamera"],
		texture: textureUrl(inst["Texture"]),
		textureLength: Math.max(0.001, +(inst["TextureLength"] ?? 1)),
		textureMode: +(inst["TextureMode"] ?? 0),
		color: colorSequence(inst["Color"]),
		transparency: sequence(inst["Transparency"], 0.5),
		emission: Math.min(1, Math.max(0, +(inst["LightEmission"] ?? 0))),
		brightness: lit(+(inst["Brightness"] ?? 1), +(inst["LightInfluence"] ?? 0)),
		zOffset: +(inst["ZOffset"] ?? 0),
	}
}

/** The first of the names that holds a number. Files keep some as name_xml. */
export const prop = (instance: object | null | undefined, names: string[], fallback: number) => {
	const inst = instance && view(instance)

	for (const name of names) {
		const value = Number(inst?.[name])

		if (inst?.[name] != null && Number.isFinite(value)) {
			return value
		}
	}

	return fallback
}

/** Fire, Sparkles and Smoke: emitters from a point. */
const legacy = (inst: Inst, local: THREE.Matrix4, over: Partial<EmitterSource>): EmitterSource => ({
	kind: "particles",
	local,
	box: null,
	rate: 20,
	lifetime: [1, 1],
	speed: [1, 1],
	spread: [0, 0],
	direction: NORMALS[1].clone(),
	acceleration: new THREE.Vector3(0, 0, 0),
	drag: 0,
	size: sequence(null, 1),
	transparency: sequence(null, 0),
	color: flat([1, 1, 1]),
	rotation: [0, 360],
	rotSpeed: [0, 0],
	texture: null,
	glyph: "dot",
	emission: 0,
	brightness: 1,
	orientation: 0,
	zOffset: 0,
	squash: null,
	locked: false,
	timeScale: prop(inst, ["TimeScale"], 1),
	grid: 1,
	flipbookFps: [1, 1],
	flipbookStartRandom: false,
	flipbookMode: 0,
	shape: 0,
	surface: false,
	inOut: 0,
	partial: 1,
	...over,
})

const FLIPBOOK_GRIDS = [1, 2, 4, 8]

/** Fire: an outer emitter in Color and a smaller, longer lived inner one in SecondaryColor, both adding light. */
const fire = (inst: Inst, local: THREE.Matrix4): EffectSource[] => {
	const size = Math.min(30, Math.max(2, prop(inst, ["Size", "size_xml"], 5)))
	// Heat is the speed along the part's Y, downward when negative.
	const heat = Math.min(25, Math.max(-25, prop(inst, ["Heat", "heat_xml"], 9)))
	const flame = { texture: FIRE_TEXTURE, emission: 1, rotSpeed: [-90, 90] satisfies Range }

	return [
		legacy(inst, local, {
			...flame,
			rate: 40,
			lifetime: [0.7, 1.3],
			speed: [heat * 0.25, heat * 0.35],
			spread: [5, 5],
			size: [
				{ Time: 0, Value: size * 0.25 },
				{ Time: 1, Value: size * 0.12 },
			],
			transparency: [
				{ Time: 0, Value: 1 },
				{ Time: 0.1, Value: 0 },
				{ Time: 0.6, Value: 0.4 },
				{ Time: 1, Value: 1 },
			],
			color: flat(color3(inst["Color"], [236 / 255, 139 / 255, 70 / 255])),
			brightness: 1.5,
		}),
		legacy(inst, local, {
			...flame,
			rate: 10,
			lifetime: [2, 3],
			speed: [heat * 0.35, heat * 0.5],
			spread: [6, 6],
			size: [
				{ Time: 0, Value: size * 0.08 },
				{ Time: 1, Value: size * 0.15 },
			],
			transparency: [
				{ Time: 0, Value: 1 },
				{ Time: 0.1, Value: 0.5 },
				{ Time: 1, Value: 1 },
			],
			color: flat(color3(inst["SecondaryColor"], [139 / 255, 80 / 255, 55 / 255])),
			brightness: 0.9,
		}),
	]
}

const fromInstance = (
	inst: Inst,
	local: THREE.Matrix4,
	box: EmitterSource["box"],
	handle: Inst,
): EffectSource | EffectSource[] | null => {
	if (inst["Enabled"] === false) {
		return null
	}

	switch (inst["ClassName"]) {
		case "ParticleEmitter": {
			const squash = points(inst["Squash"])

			return {
				kind: "particles",
				local,
				box,
				rate: Math.min(Math.max(0, prop(inst, ["Rate"], 20)), MAX_RATE),
				lifetime: range(inst["Lifetime"], [5, 10]),
				speed: range(inst["Speed"], [5, 5]),
				spread: [+(item(inst["SpreadAngle"], 0) ?? 0), +(item(inst["SpreadAngle"], 1) ?? 0)],
				direction: normal(inst["EmissionDirection"], 1),
				acceleration: new THREE.Vector3(...color3(inst["Acceleration"], [0, 0, 0])),
				drag: +(inst["Drag"] ?? 0),
				size: sequence(inst["Size"], 1),
				transparency: sequence(inst["Transparency"], 0),
				color: colorSequence(inst["Color"]),
				rotation: range(inst["Rotation"], [0, 0]),
				rotSpeed: range(inst["RotSpeed"], [0, 0]),
				texture: textureUrl(inst["Texture"]),
				glyph: "dot",
				emission: Math.min(1, Math.max(0, +(inst["LightEmission"] ?? 0))),
				// Brightness only counts as far as world lighting does not.
				brightness: lit(+(inst["Brightness"] ?? 1), +(inst["LightInfluence"] ?? 0)),
				orientation: +(inst["Orientation"] ?? 0),
				zOffset: +(inst["ZOffset"] ?? 0),
				squash: squash?.some((point) => point.Value || point.Envelope) ? squash : null,
				locked: !!inst["LockedToPart"],
				timeScale: +(inst["TimeScale"] ?? 1),
				grid: FLIPBOOK_GRIDS[Number(inst["FlipbookLayout"] ?? 0)] ?? 1,
				flipbookFps: range(inst["FlipbookFramerate"], [1, 1]),
				flipbookStartRandom: !!inst["FlipbookStartRandom"],
				flipbookMode: +(inst["FlipbookMode"] ?? 0),
				shape: +(inst["Shape"] ?? 0),
				surface: +(inst["ShapeStyle"] ?? 0) === 1,
				inOut: +(inst["ShapeInOut"] ?? 0),
				partial: Math.min(1, Math.max(0, +(inst["ShapePartial"] ?? 1))),
			}
		}

		case "Fire":
			return fire(inst, local)

		case "Sparkles":
			return legacy(inst, local, {
				rate: 25,
				lifetime: [1.2, 2.2],
				speed: [1.5, 4],
				spread: [180, 180],
				size: [
					{ Time: 0, Value: 0.75 },
					{ Time: 1, Value: 0.6 },
				],
				transparency: [
					{ Time: 0, Value: 0 },
					{ Time: 0.7, Value: 0 },
					{ Time: 1, Value: 1 },
				],
				color: flat(color3(inst["SparkleColor"], [0.56, 0.31, 1])),
				texture: SPARKLES_TEXTURE,
				glyph: "star",
				brightness: 1.5,
			})

		case "Smoke": {
			const size = prop(inst, ["Size", "size_xml"], 1)
			const rise = prop(inst, ["RiseVelocity", "riseVelocity_xml"], 1)
			const opacity = prop(inst, ["Opacity", "opacity_xml"], 0.5)
			// Roblox's pictures show a haze several studs wide even at the smallest Size.
			const scale = size + 1
			const peak = Math.min(1, opacity * 0.8)
			return legacy(inst, local, {
				rate: 12,
				lifetime: [4, 5],
				speed: [rise * 0.8, rise],
				spread: [20, 20],
				size: [
					{ Time: 0, Value: scale },
					{ Time: 1, Value: scale * 7 },
				],
				// Fades in and out as the alpha of the client's smoke_color.dds does.
				transparency: [
					{ Time: 0, Value: 1 - peak * 0.05 },
					{ Time: 0.33, Value: 1 - peak },
					{ Time: 1, Value: 1 },
				],
				color: flat(color3(inst["Color"], [1, 1, 1])),
				rotSpeed: [-20, 20],
				texture: SMOKE_TEXTURE,
			})
		}

		case "PointLight":
		case "SpotLight":
		case "SurfaceLight":
			return {
				kind: "light",
				type: inst["ClassName"] === "PointLight" ? "point" : "spot",
				local,
				color: new THREE.Color(...color3(inst["Color"])),
				brightness: +(inst["Brightness"] ?? 1),
				range: Math.min(+(inst["Range"] ?? (inst["ClassName"] === "PointLight" ? 8 : 16)), 60),
				angle: +(inst["Angle"] ?? 90),
				direction: normal(inst["Face"], 5),
			}

		case "Beam": {
			const shared = ribbon(inst, handle)
			return shared
				? {
						...shared,
						kind: "beam",
						curve: [+(inst["CurveSize0"] ?? 0), +(inst["CurveSize1"] ?? 0)],
						width: [+(inst["Width0"] ?? 1), +(inst["Width1"] ?? 1)],
						segments: Math.min(100, Math.max(1, Math.round(+(inst["Segments"] ?? 10)))),
						textureSpeed: +(inst["TextureSpeed"] ?? 1),
					}
				: null
		}

		case "Trail": {
			const shared = ribbon(inst, handle)
			return shared
				? {
						...shared,
						kind: "trail",
						lifetime: Math.min(20, Math.max(0.01, +(inst["Lifetime"] ?? 2))),
						minLength: Math.max(0, +(inst["MinLength"] ?? 0.1)),
						maxLength: Math.max(0, +(inst["MaxLength"] ?? 0)),
						widthScale: sequence(inst["WidthScale"], 1),
					}
				: null
		}

		default:
			return null
	}
}

const PARTICLE_CLASSES = new Set(["ParticleEmitter", "Fire", "Smoke", "Sparkles"])

const isPart = (inst: Inst) => inst["CFrame"] !== undefined && (inst["Size"] ?? inst["size"]) !== undefined

const looseIn = (inst: Inst, out: Inst[]) => {
	for (const child of childrenOf(inst)) {
		if (PARTICLE_CLASSES.has(String(child["ClassName"]))) {
			out.push(child)
		} else if (child["ClassName"] !== "Attachment" && !isPart(child)) {
			looseIn(child, out)
		}
	}

	return out
}

/** Particle effects under a container's scripts and folders rather than a part. Roblox's thumbnailer moves them to the nearest part. */
export const looseEffects = (container: object): readonly object[] => looseIn(view(container), [])

/** Each placed in the Handle's space. `loose` are effects moved into the Handle. */
export const collectEffects = (handleInstance: object, loose: readonly object[] = []): EffectSource[] => {
	const handle = view(handleInstance)
	const size = color3(handle["Size"] ?? handle["size"], [1, 1, 1])
	const effects: EffectSource[] = []
	const add = (effect: EffectSource | EffectSource[] | null) => {
		if (effect) {
			effects.push(...[effect].flat())
		}
	}

	for (const child of childrenOf(handle)) {
		if (child["ClassName"] === "Attachment") {
			const local = cframe(child["CFrame"])

			for (const inner of childrenOf(child)) {
				add(fromInstance(inner, local, null, handle))
			}
		} else {
			add(fromInstance(child, new THREE.Matrix4(), size, handle))

			if (!PARTICLE_CLASSES.has(String(child["ClassName"])) && !isPart(child)) {
				for (const inner of looseIn(child, [])) {
					add(fromInstance(inner, new THREE.Matrix4(), size, handle))
				}
			}
		}
	}

	for (const inner of loose) {
		add(fromInstance(view(inner), new THREE.Matrix4(), size, handle))
	}

	return effects
}

export const evaluate = (points: Sequence, t: number, envelope: number) => {
	let prev = points[0]

	for (let i = 1; i < points.length; i++) {
		const next = points[i]

		if (!prev || !next) {
			break
		}

		if (t <= next.Time) {
			const span = next.Time - prev.Time || 1
			const k = (t - prev.Time) / span
			const value = prev.Value + (next.Value - prev.Value) * k
			const spread = (prev.Envelope ?? 0) + ((next.Envelope ?? 0) - (prev.Envelope ?? 0)) * k
			return value + spread * envelope
		}

		prev = next
	}

	const last = must(prev, "sequence point")
	return last.Value + (last.Envelope ?? 0) * envelope
}

const evaluateColor = (points: ColorSequence, t: number, out: THREE.Color) => {
	let prev = points[0]

	for (let i = 1; i < points.length; i++) {
		const next = points[i]

		if (!prev || !next) {
			break
		}

		if (t <= next.Time) {
			const k = (t - prev.Time) / (next.Time - prev.Time || 1)
			return out.setRGB(
				prev.Value[0] + (next.Value[0] - prev.Value[0]) * k,
				prev.Value[1] + (next.Value[1] - prev.Value[1]) * k,
				prev.Value[2] + (next.Value[2] - prev.Value[2]) * k,
			)
		}

		prev = next
	}

	return out.setRGB(...must(prev, "colour point").Value)
}

const between = ([min, max]: Range) => min + Math.random() * (max - min)

/** For emitters with no texture of their own, and while one loads. */
let softDot: THREE.Texture | null = null

const defaultTexture = () => {
	if (!softDot) {
		const canvas = document.createElement("canvas")
		canvas.width = canvas.height = 64
		const ctx = must(canvas.getContext("2d"), "particle canvas")
		const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
		gradient.addColorStop(0, "rgba(255,255,255,1)")
		gradient.addColorStop(0.4, "rgba(255,255,255,0.6)")
		gradient.addColorStop(1, "rgba(255,255,255,0)")
		ctx.fillStyle = gradient
		ctx.fillRect(0, 0, 64, 64)
		softDot = new THREE.CanvasTexture(canvas)
		softDot.premultiplyAlpha = true
	}

	return softDot
}

/** Sparkles' star: four long rays, four short ones between them, and a glow. */
let star: THREE.Texture | null = null

const starTexture = () => {
	if (!star) {
		const canvas = document.createElement("canvas")
		canvas.width = canvas.height = 128
		const ctx = must(canvas.getContext("2d"), "particle canvas")
		const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 40)
		glow.addColorStop(0, "rgba(255,255,255,0.9)")
		glow.addColorStop(0.3, "rgba(255,255,255,0.35)")
		glow.addColorStop(1, "rgba(255,255,255,0)")
		ctx.fillStyle = glow
		ctx.fillRect(0, 0, 128, 128)
		ctx.translate(64, 64)

		for (let i = 0; i < 8; i++) {
			const length = i % 2 ? 44 : 63
			const ray = ctx.createLinearGradient(0, 0, length, 0)
			ray.addColorStop(0, "rgba(255,255,255,1)")
			ray.addColorStop(1, "rgba(255,255,255,0)")
			ctx.fillStyle = ray
			ctx.beginPath()
			ctx.moveTo(0, -3.5)
			ctx.lineTo(length, 0)
			ctx.lineTo(0, 3.5)
			ctx.fill()
			ctx.rotate(Math.PI / 4)
		}

		star = new THREE.CanvasTexture(canvas)
		star.premultiplyAlpha = true
	}

	return star
}

// Each particle is a quad, placed and turned on the GPU as Orientation says.
const VERTEX = `
	attribute vec3 iCenter;
	attribute vec3 iVelocity;
	attribute vec2 iSize;
	attribute float iAlpha;
	attribute vec3 iColor;
	attribute float iRotation;
	attribute float iFrame;
	uniform float uOrientation;
	uniform float uZOffset;
	varying vec2 vUv;
	varying float vAlpha;
	varying vec3 vColor;
	varying float vFrame;

	void main() {
		vec3 center = (modelViewMatrix * vec4(iCenter, 1.0)).xyz;
		vec3 toEye = normalize(-center);
		vec3 right = vec3(1.0, 0.0, 0.0);
		vec3 up = vec3(0.0, 1.0, 0.0);

		if (uOrientation > 0.5) {
			vec3 axis = uOrientation < 1.5
				? (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz
				: (modelViewMatrix * vec4(iVelocity, 0.0)).xyz;
			float length_ = length(axis);

			if (length_ > 1e-5) {
				axis /= length_;

				if (uOrientation < 2.5) {
					// Upright along the axis, turned to the camera as far as that allows.
					vec3 side = cross(axis, toEye);

					if (length(side) > 1e-5) {
						up = axis;
						right = normalize(side);
					}
				} else {
					// Flat across the direction of travel.
					vec3 helper = abs(axis.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
					right = normalize(cross(helper, axis));
					up = cross(axis, right);
				}
			}
		}

		// Roblox draws a particle twice its Size across.
		vec2 corner = position.xy * iSize * 2.0;
		float c = cos(iRotation);
		float s = sin(iRotation);
		corner = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y);

		vec3 view = center + right * corner.x + up * corner.y;

		// ZOffset moves it along the line of sight, scaled to cover the same pixels.
		float depth = length(center);
		view *= max(0.01, (depth - uZOffset) / max(depth, 1e-4));

		gl_Position = projectionMatrix * vec4(view, 1.0);
		vUv = position.xy + 0.5;
		vAlpha = iAlpha;
		vColor = iColor;
		vFrame = iFrame;
	}
`

// Textures are premultiplied, so filtering does not leave dark edges.
const FRAGMENT = `
	uniform sampler2D uMap;
	uniform float uGrid;
	uniform float uEmission;
	varying vec2 vUv;
	varying float vAlpha;
	varying vec3 vColor;
	varying float vFrame;

	void main() {
		// Kept off the cell's border, so a flipbook does not show its neighbours.
		vec2 p = clamp(vUv, 0.004, 0.996);
		float cell = floor(vFrame);
		vec2 uv = (vec2(mod(cell, uGrid), uGrid - 1.0 - floor(cell / uGrid)) + p) / uGrid;
		vec4 texel = texture2D(uMap, uv) * vAlpha;

		if (texel.a < 0.002 && max(texel.r, max(texel.g, texel.b)) < 0.002) {
			discard;
		}

		vec3 rgb = texel.rgb * vColor;

		// Only the blended part dims what is behind. Roblox's pictures give pure light its texture's alpha or its brightness, whichever is more.
		float glow = min(1.0, max(rgb.r, max(rgb.g, rgb.b)));
		gl_FragColor = vec4(rgb, uEmission < 1.0 ? texel.a * (1.0 - uEmission) : max(texel.a, glow));
	}
`

const tempMatrix = new THREE.Matrix4()
// Its own, as sorting runs while the shared one still holds the emitter's place.
const sortMatrix = new THREE.Matrix4()
const tempVector = new THREE.Vector3()
const tempColor = new THREE.Color()
const tempQuat = new THREE.Quaternion()
const toCentre = new THREE.Vector3()
const spotDirection = new THREE.Vector3()

/** Partial narrows a cylinder at the emission end, holes a disc and caps a sphere. */
export const shapePoint = (
	source: EmitterSource,
	box: [number, number, number],
	point: THREE.Vector3,
	out: THREE.Vector3,
) => {
	const half = new THREE.Vector3(box[0] / 2, box[1] / 2, box[2] / 2)
	const axis = source.direction
	const across: [THREE.Vector3, THREE.Vector3] =
		Math.abs(axis.x) > 0.5
			? [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]
			: Math.abs(axis.y) > 0.5
				? [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)]
				: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)]
	const angle = Math.random() * Math.PI * 2
	const radial = across[0]
		.clone()
		.multiplyScalar(Math.cos(angle))
		.addScaledVector(across[1], Math.sin(angle))

	switch (source.shape) {
		case 1: {
			// Sphere
			const cos = 1 - Math.random() * (1 - Math.cos(Math.PI * source.partial))
			out.copy(axis)
				.multiplyScalar(cos)
				.addScaledVector(radial, Math.sqrt(Math.max(0, 1 - cos * cos)))
			const reach = source.surface ? 1 : Math.cbrt(Math.random())
			point.copy(out).multiply(half).multiplyScalar(reach)
			return
		}

		case 2: {
			// Cylinder
			const along = Math.random() * 2 - 1
			const radius = 1 + (source.partial - 1) * ((along + 1) / 2)
			const reach = (source.surface ? 1 : Math.sqrt(Math.random())) * radius
			point.copy(axis).multiplyScalar(along).addScaledVector(radial, reach).multiply(half)
			out.copy(radial)
			return
		}

		case 3: {
			// Disc
			const inner = 1 - source.partial
			const reach = source.surface ? 1 : Math.sqrt(inner * inner + Math.random() * (1 - inner * inner))
			point.copy(radial).multiplyScalar(reach).multiply(half)
			out.copy(axis)
			return
		}

		default:
			if (source.surface) {
				// Box surface: a face picked by its area.
				const areas: [number, number, number] = [box[1] * box[2], box[0] * box[2], box[0] * box[1]]
				let pick = Math.random() * (areas[0] + areas[1] + areas[2])
				const face = pick < areas[0] ? 0 : (pick -= areas[0]) < areas[1] ? 1 : 2
				point.set(
					(Math.random() * 2 - 1) * half.x,
					(Math.random() * 2 - 1) * half.y,
					(Math.random() * 2 - 1) * half.z,
				)
				point.setComponent(face, (Math.random() < 0.5 ? -1 : 1) * half.getComponent(face))
			} else {
				point.set(
					(Math.random() - 0.5) * box[0],
					(Math.random() - 0.5) * box[1],
					(Math.random() - 0.5) * box[2],
				)
			}

			out.copy(axis)
	}
}

/** Which cell of the flipbook a particle shows, by FlipbookMode. */
export const flipbookFrame = (
	mode: number,
	cells: number,
	start: number,
	age: number,
	fps: number,
	t: number,
	seed: number,
) => {
	if (cells <= 1) {
		return 0
	}

	const steps = start + age * fps

	switch (mode) {
		case 1:
			// OneShot plays the book once over the particle's life, whatever the framerate.
			return Math.min(cells - 1, Math.floor(t * cells))
		case 2: {
			const period = 2 * (cells - 1)
			const at = Math.floor(steps) % period
			return at < cells ? at : period - at
		}
		case 3: {
			// A new random cell every frame step, the same one for the whole step.
			const n = Math.sin((Math.floor(steps) + 1) * 12.9898 + seed * 78.233) * 43758.5453
			return Math.floor((n - Math.floor(n)) * cells)
		}
		default:
			return Math.floor(steps) % cells
	}
}

/** Most particles one emitter keeps, and all emitters together. */
const EMITTER_CAP = 2000
const TOTAL_CAP = 8000
// The fewest one emitter gets, however busy the others are.
const EMITTER_FLOOR = 64
let liveCapacity = 0

/** Past its share an emitter spawns fewer, more opaque particles, so it thins evenly instead of stuttering. */
export const particleBudget = (rate: number, longestLife: number, available: number) => {
	const wanted = Math.ceil(rate * longestLife * 1.2) + 8
	const capacity = Math.max(8, Math.min(wanted, EMITTER_CAP, Math.max(EMITTER_FLOOR, available)))
	const lod = Math.min(1, capacity / wanted)
	return { capacity, rate: rate * lod, boost: 1 / lod }
}

/** Squash as width and height factors: above 0 narrower and taller, below 0 wider and shorter. */
export const squashed = (squash: number): [number, number] =>
	squash >= 0 ? [1 / (1 + squash), 1 + squash] : [1 - squash, 1 / (1 - squash)]

/** An attribute and the Float32Array it was made over, which three types only as some TypedArray. */
interface FloatAttribute<A extends THREE.BufferAttribute> {
	readonly attribute: A
	readonly array: Float32Array
}

const instanced = (length: number, size: number): FloatAttribute<THREE.InstancedBufferAttribute> => {
	const array = new Float32Array(length)
	return { array, attribute: new THREE.InstancedBufferAttribute(array, size) }
}

class Emitter {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
	private readonly source: EmitterSource
	private readonly capacity: number
	private count = 0
	// Roblox's first particle comes half a period in.
	private carry = 0.5

	private readonly position: Float32Array
	private readonly velocity: Float32Array
	private readonly age: Float32Array
	private readonly life: Float32Array
	private readonly spin: Float32Array
	private readonly turn: Float32Array
	private readonly sizeEnvelope: Float32Array
	private readonly fadeEnvelope: Float32Array
	private readonly squashEnvelope: Float32Array
	private readonly frameStart: Float32Array
	private readonly frameRate: Float32Array
	private readonly seed: Float32Array
	/** Spawns per second, after the budget. */
	private readonly rate: number
	/** How much more opaque each particle is when the budget thinned them. */
	private readonly boost: number

	/** Back to front, for emitters that are not purely additive. */
	private readonly order: Uint32Array
	private readonly depth: Float32Array
	private camera: THREE.Camera | null = null
	private disposed = false
	private readonly uniforms: {
		uMap: { value: THREE.Texture }
		uGrid: { value: number }
		uEmission: { value: number }
		uOrientation: { value: number }
		uZOffset: { value: number }
	}

	private readonly geometry: THREE.InstancedBufferGeometry
	private readonly attributes: Record<
		"iCenter" | "iVelocity" | "iSize" | "iAlpha" | "iColor" | "iRotation" | "iFrame",
		FloatAttribute<THREE.InstancedBufferAttribute>
	>

	constructor(source: EmitterSource) {
		this.source = source
		const budget = particleBudget(source.rate, source.lifetime[1], TOTAL_CAP - liveCapacity)
		this.capacity = budget.capacity
		this.rate = budget.rate
		this.boost = budget.boost
		liveCapacity += this.capacity

		const n = this.capacity
		this.position = new Float32Array(n * 3)
		this.velocity = new Float32Array(n * 3)
		this.age = new Float32Array(n)
		this.life = new Float32Array(n)
		this.spin = new Float32Array(n)
		this.turn = new Float32Array(n)
		this.sizeEnvelope = new Float32Array(n)
		this.fadeEnvelope = new Float32Array(n)
		this.squashEnvelope = new Float32Array(n)
		this.frameStart = new Float32Array(n)
		this.frameRate = new Float32Array(n)
		this.seed = new Float32Array(n)
		this.order = new Uint32Array(n)
		this.depth = new Float32Array(n)

		this.geometry = new THREE.InstancedBufferGeometry()
		this.geometry.setAttribute(
			"position",
			new THREE.BufferAttribute(
				new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
				3,
			),
		)
		this.geometry.setIndex([0, 1, 2, 0, 2, 3])

		this.attributes = {
			iCenter: instanced(n * 3, 3),
			iVelocity: instanced(n * 3, 3),
			iSize: instanced(n * 2, 2),
			iAlpha: instanced(n, 1),
			iColor: instanced(n * 3, 3),
			iRotation: instanced(n, 1),
			iFrame: instanced(n, 1),
		}

		for (const [name, { attribute }] of Object.entries(this.attributes)) {
			attribute.setUsage(THREE.DynamicDrawUsage)
			this.geometry.setAttribute(name, attribute)
		}

		this.geometry.instanceCount = 0

		// three keeps this very object as material.uniforms.
		const uniforms = (this.uniforms = {
			uMap: { value: source.glyph === "star" ? starTexture() : defaultTexture() },
			uGrid: { value: 1 },
			uEmission: { value: source.emission },
			uOrientation: { value: source.orientation },
			uZOffset: { value: source.zOffset },
		})

		const material = new THREE.ShaderMaterial({
			vertexShader: VERTEX,
			fragmentShader: FRAGMENT,
			uniforms,
			transparent: true,
			depthWrite: false,
			side: THREE.DoubleSide,
			blending: THREE.CustomBlending,
			blendSrc: THREE.OneFactor,
			blendDst: source.emission >= 1 ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
			blendSrcAlpha: THREE.OneFactor,
			blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
		})

		this.mesh = new THREE.Mesh(this.geometry, material)
		this.mesh.frustumCulled = false
		this.mesh.matrixAutoUpdate = false
		this.mesh.onBeforeRender = (renderer, _scene, camera) => {
			this.camera = camera
			s3tc ??= renderer.extensions.has("WEBGL_compressed_texture_s3tc")
		}

		if (source.texture) {
			void loadTexture(source.texture).then((texture) => {
				if (!texture) {
					return
				}

				if (this.disposed) {
					texture.dispose()
					return
				}

				texture.anisotropy = 4
				uniforms.uMap.value = texture
				uniforms.uGrid.value = source.grid
			})
		}
	}

	/** `world` is where the emitter is now, in the avatar's space. */
	update(dt: number, world: THREE.Matrix4, scale: number) {
		this.step(dt, world, scale)
		this.write(world)
	}

	/** Starts over with no particles, then runs `frames` steps of `dt` where the emitter is now. */
	fastForward(frames: number, dt: number, world: THREE.Matrix4, scale: number) {
		this.count = 0
		this.carry = 0.5

		for (let i = 0; i < frames; i++) {
			this.step(dt, world, scale)
		}

		this.write(world)
	}

	private step(dt: number, world: THREE.Matrix4, scale: number) {
		const source = this.source
		const step = dt * source.timeScale

		// Drag is how quickly speed halves.
		const damp = 0.5 ** (source.drag * step)

		// Indexes below count are always in the arrays, so ?? 0 never applies.
		const { age, life, velocity, position, spin, turn } = this

		for (let i = 0; i < this.count;) {
			age[i] = (age[i] ?? 0) + step

			if ((age[i] ?? 0) >= (life[i] ?? 0)) {
				this.remove(i)
				continue
			}

			const j = i * 3
			velocity[j] = ((velocity[j] ?? 0) + source.acceleration.x * step) * damp
			velocity[j + 1] = ((velocity[j + 1] ?? 0) + source.acceleration.y * step) * damp
			velocity[j + 2] = ((velocity[j + 2] ?? 0) + source.acceleration.z * step) * damp
			position[j] = (position[j] ?? 0) + (velocity[j] ?? 0) * step
			position[j + 1] = (position[j + 1] ?? 0) + (velocity[j + 1] ?? 0) * step
			position[j + 2] = (position[j + 2] ?? 0) + (velocity[j + 2] ?? 0) * step
			spin[i] = (spin[i] ?? 0) + (turn[i] ?? 0) * step
			i++
		}

		this.carry += this.rate * step

		while (this.carry >= 1) {
			this.carry -= 1

			if (this.count < this.capacity) {
				this.spawn(world, scale)
			}
		}
	}

	private spawn(world: THREE.Matrix4, scale: number) {
		const source = this.source
		const i = this.count++
		const j = i * 3

		const direction = source.direction.clone()
		tempVector.set(0, 0, 0)

		if (source.box) {
			shapePoint(source, source.box, tempVector, direction)
		}

		// Inward turns around, and InAndOut picks either way for each particle.
		if (source.inOut === 1 || (source.inOut === 2 && Math.random() < 0.5)) {
			direction.negate()
		}

		if (source.locked) {
			// Kept in the emitter's space, and placed in the avatar's each frame.
			tempVector.multiplyScalar(scale)
		} else {
			tempVector.multiplyScalar(scale).applyMatrix4(world)
		}

		this.position[j] = tempVector.x
		this.position[j + 1] = tempVector.y
		this.position[j + 2] = tempVector.z

		const sideways = Math.abs(direction.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
		const u = sideways.cross(direction).normalize()
		const v = direction.clone().cross(u).normalize()

		direction.applyAxisAngle(u, (((Math.random() * 2 - 1) * source.spread[0]) / 180) * Math.PI)
		direction.applyAxisAngle(v, (((Math.random() * 2 - 1) * source.spread[1]) / 180) * Math.PI)

		if (!source.locked) {
			tempQuat.setFromRotationMatrix(world)
			direction.applyQuaternion(tempQuat)
		}

		const speed = between(source.speed) * scale
		this.velocity[j] = direction.x * speed
		this.velocity[j + 1] = direction.y * speed
		this.velocity[j + 2] = direction.z * speed

		this.age[i] = 0
		this.life[i] = Math.max(0.01, between(source.lifetime))
		this.spin[i] = (between(source.rotation) / 180) * Math.PI
		this.turn[i] = (between(source.rotSpeed) / 180) * Math.PI
		this.sizeEnvelope[i] = Math.random() * 2 - 1
		this.fadeEnvelope[i] = Math.random() * 2 - 1
		this.squashEnvelope[i] = Math.random() * 2 - 1
		this.frameStart[i] = source.flipbookStartRandom
			? Math.floor(Math.random() * source.grid * source.grid)
			: 0
		this.frameRate[i] = between(source.flipbookFps)
		this.seed[i] = Math.random()
	}

	private remove(i: number) {
		const last = --this.count

		if (i === last) {
			return
		}

		for (const array of [this.position, this.velocity]) {
			array[i * 3] = array[last * 3] ?? 0
			array[i * 3 + 1] = array[last * 3 + 1] ?? 0
			array[i * 3 + 2] = array[last * 3 + 2] ?? 0
		}

		for (const array of [
			this.age,
			this.life,
			this.spin,
			this.turn,
			this.sizeEnvelope,
			this.fadeEnvelope,
			this.squashEnvelope,
			this.frameStart,
			this.frameRate,
			this.seed,
		]) {
			array[i] = array[last] ?? 0
		}
	}

	/** By the last camera. Being a frame behind does not show. */
	private sort(world: THREE.Matrix4) {
		const order = this.order

		for (let i = 0; i < this.count; i++) {
			order[i] = i
		}

		if (!this.camera || this.source.emission >= 1 || this.count < 2) {
			return
		}

		sortMatrix.multiplyMatrices(this.camera.matrixWorldInverse, this.mesh.matrixWorld)

		if (this.source.locked) {
			sortMatrix.multiply(world)
		}

		const e = sortMatrix.elements

		const { depth, position } = this

		for (let i = 0; i < this.count; i++) {
			const j = i * 3
			depth[i] =
				e[2] * (position[j] ?? 0) + e[6] * (position[j + 1] ?? 0) + e[10] * (position[j + 2] ?? 0)
		}

		order.subarray(0, this.count).sort((a, b) => (depth[a] ?? 0) - (depth[b] ?? 0))
	}

	private write(world: THREE.Matrix4) {
		const source = this.source
		const a = this.attributes
		const center = a.iCenter.array
		const velocity = a.iVelocity.array
		const size = a.iSize.array
		const alpha = a.iAlpha.array
		const color = a.iColor.array
		const rotation = a.iRotation.array
		const frame = a.iFrame.array
		const cells = source.grid * source.grid

		tempQuat.setFromRotationMatrix(world)
		this.sort(world)

		// Indexes below count are always in the arrays, so ?? 0 never applies.
		const { position, age, life, spin } = this

		for (let k = 0; k < this.count; k++) {
			const i = this.order[k] ?? 0
			const j = i * 3
			const o = k * 3
			const t = (age[i] ?? 0) / (life[i] ?? 1)

			tempVector.set(position[j] ?? 0, position[j + 1] ?? 0, position[j + 2] ?? 0)

			if (source.locked) {
				tempVector.applyMatrix4(world)
			}

			center[o] = tempVector.x
			center[o + 1] = tempVector.y
			center[o + 2] = tempVector.z

			tempVector.set(this.velocity[j] ?? 0, this.velocity[j + 1] ?? 0, this.velocity[j + 2] ?? 0)

			if (source.locked) {
				tempVector.applyQuaternion(tempQuat)
			}

			velocity[o] = tempVector.x
			velocity[o + 1] = tempVector.y
			velocity[o + 2] = tempVector.z

			const s = Math.max(0, evaluate(source.size, t, this.sizeEnvelope[i] ?? 0))
			const [w, h] = source.squash
				? squashed(evaluate(source.squash, t, this.squashEnvelope[i] ?? 0))
				: [1, 1]
			size[k * 2] = s * w
			size[k * 2 + 1] = s * h

			const opacity =
				1 - Math.min(1, Math.max(0, evaluate(source.transparency, t, this.fadeEnvelope[i] ?? 0)))
			alpha[k] = Math.min(1, opacity * this.boost)

			evaluateColor(source.color, t, tempColor)
			color[o] = tempColor.r * source.brightness
			color[o + 1] = tempColor.g * source.brightness
			color[o + 2] = tempColor.b * source.brightness

			rotation[k] = spin[i] ?? 0
			frame[k] = flipbookFrame(
				source.flipbookMode,
				cells,
				this.frameStart[i] ?? 0,
				age[i] ?? 0,
				this.frameRate[i] ?? 0,
				t,
				this.seed[i] ?? 0,
			)
		}

		for (const { attribute } of Object.values(a)) {
			attribute.needsUpdate = true
		}

		this.geometry.instanceCount = this.count
	}

	dispose() {
		this.disposed = true
		liveCapacity -= this.capacity
		this.mesh.removeFromParent()
		this.geometry.dispose()

		const material = this.mesh.material
		const map = this.uniforms.uMap.value

		if (map && map !== softDot && map !== star) {
			map.dispose()
		}

		material.dispose()
	}
}

// Two vertices per point, spread along a fixed direction or across the line of sight.
const RIBBON_VERTEX = `
	attribute vec3 aSide;
	attribute vec3 aTangent;
	attribute float aEdge;
	attribute vec4 aColor;
	uniform float uFaceCamera;
	uniform float uZOffset;
	varying vec2 vUv;
	varying vec4 vColor;

	void main() {
		vec3 center = (modelViewMatrix * vec4(position, 1.0)).xyz;
		vec3 view;

		if (uFaceCamera > 0.5) {
			vec3 tangent = (modelViewMatrix * vec4(aTangent, 0.0)).xyz;
			vec3 side = cross(tangent, normalize(-center));
			float length_ = length(side);
			view = center + (length_ > 1e-5 ? side / length_ : vec3(0.0, 1.0, 0.0)) * length(aSide) * aEdge;
		} else {
			view = (modelViewMatrix * vec4(position + aSide * aEdge, 1.0)).xyz;
		}

		float depth = length(center);
		view *= max(0.01, (depth - uZOffset) / max(depth, 1e-4));

		gl_Position = projectionMatrix * vec4(view, 1.0);
		vUv = uv;
		vColor = aColor;
	}
`

const RIBBON_FRAGMENT = `
	uniform sampler2D uMap;
	uniform float uEmission;
	uniform float uOffset;
	varying vec2 vUv;
	varying vec4 vColor;

	void main() {
		vec4 texel = texture2D(uMap, vec2(vUv.x - uOffset, vUv.y)) * vColor.a;
		vec3 rgb = texel.rgb * vColor.rgb;

		if (texel.a < 0.002 && max(rgb.r, max(rgb.g, rgb.b)) < 0.002) {
			discard;
		}

		float glow = min(1.0, max(rgb.r, max(rgb.g, rgb.b)));
		gl_FragColor = vec4(rgb, mix(texel.a, glow, uEmission));
	}
`

/** For a beam or trail drawn in its colour alone. */
let white: THREE.Texture | null = null

const whiteTexture = () => {
	if (!white) {
		white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
		white.needsUpdate = true
	}

	return white
}

interface Section {
	center: THREE.Vector3
	/** Half its width, pointing to one edge. */
	side: THREE.Vector3
	tangent: THREE.Vector3
	u: number
	/** How far along, or how old, for colour and transparency. */
	t: number
}

class Ribbon {
	readonly mesh: THREE.Mesh
	private readonly source: RibbonSource
	private readonly capacity: number
	private readonly geometry: THREE.BufferGeometry
	private readonly material: THREE.ShaderMaterial
	private disposed = false
	private readonly attributes: Record<
		"position" | "aSide" | "aTangent" | "aEdge" | "uv" | "aColor",
		FloatAttribute<THREE.BufferAttribute>
	>
	private readonly uniforms: {
		uMap: { value: THREE.Texture }
		uEmission: { value: number }
		uOffset: { value: number }
		uFaceCamera: { value: number }
		uZOffset: { value: number }
	}

	constructor(source: RibbonSource, capacity: number) {
		this.source = source
		this.capacity = capacity

		const vertices = capacity * 2
		this.geometry = new THREE.BufferGeometry()

		const dynamic = (size: number): FloatAttribute<THREE.BufferAttribute> => {
			const array = new Float32Array(vertices * size)
			const attribute = new THREE.BufferAttribute(array, size)
			attribute.setUsage(THREE.DynamicDrawUsage)
			return { array, attribute }
		}

		this.attributes = {
			position: dynamic(3),
			aSide: dynamic(3),
			aTangent: dynamic(3),
			aEdge: dynamic(1),
			uv: dynamic(2),
			aColor: dynamic(4),
		}

		for (const [name, { attribute }] of Object.entries(this.attributes)) {
			this.geometry.setAttribute(name, attribute)
		}

		const edge = this.attributes.aEdge.array
		const index: number[] = []

		for (let i = 0; i < capacity; i++) {
			edge[i * 2] = -1
			edge[i * 2 + 1] = 1

			if (i < capacity - 1) {
				const a = i * 2
				index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
			}
		}

		this.geometry.setIndex(index)
		this.geometry.setDrawRange(0, 0)

		// three keeps this very object as material.uniforms.
		this.uniforms = {
			uMap: { value: whiteTexture() },
			uEmission: { value: source.emission },
			uOffset: { value: 0 },
			uFaceCamera: { value: source.faceCamera ? 1 : 0 },
			uZOffset: { value: source.zOffset },
		}

		this.material = new THREE.ShaderMaterial({
			vertexShader: RIBBON_VERTEX,
			fragmentShader: RIBBON_FRAGMENT,
			uniforms: this.uniforms,
			transparent: true,
			depthWrite: false,
			side: THREE.DoubleSide,
			blending: THREE.CustomBlending,
			blendSrc: THREE.OneFactor,
			blendDst: THREE.OneMinusSrcAlphaFactor,
			blendSrcAlpha: THREE.OneFactor,
			blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
		})

		this.mesh = new THREE.Mesh(this.geometry, this.material)
		this.mesh.frustumCulled = false
		this.mesh.matrixAutoUpdate = false

		if (source.texture) {
			void loadTexture(source.texture).then((texture) => {
				if (!texture) {
					return
				}

				if (this.disposed) {
					texture.dispose()
					return
				}

				texture.wrapS = THREE.RepeatWrapping
				texture.anisotropy = 4
				this.uniforms.uMap.value = texture
			})
		}
	}

	set offset(value: number) {
		this.uniforms.uOffset.value = value
	}

	/** At most as many points as it was made for. */
	draw(sections: Section[]) {
		const count = Math.min(sections.length, this.capacity)
		const a = this.attributes
		const position = a.position.array
		const side = a.aSide.array
		const tangent = a.aTangent.array
		const uv = a.uv.array
		const color = a.aColor.array

		for (let i = 0; i < count; i++) {
			const section = sections[i]

			if (!section) {
				break
			}

			const alpha = 1 - Math.min(1, Math.max(0, evaluate(this.source.transparency, section.t, 0)))
			evaluateColor(this.source.color, section.t, tempColor)

			for (let k = 0; k < 2; k++) {
				const v = i * 2 + k
				section.center.toArray(position, v * 3)
				section.side.toArray(side, v * 3)
				section.tangent.toArray(tangent, v * 3)
				uv[v * 2] = section.u
				uv[v * 2 + 1] = k
				color[v * 4] = tempColor.r * this.source.brightness
				color[v * 4 + 1] = tempColor.g * this.source.brightness
				color[v * 4 + 2] = tempColor.b * this.source.brightness
				color[v * 4 + 3] = alpha
			}
		}

		for (const { attribute } of Object.values(a)) {
			attribute.needsUpdate = true
		}

		this.geometry.setDrawRange(0, count >= 2 ? (count - 1) * 6 : 0)
	}

	dispose() {
		this.disposed = true
		this.mesh.removeFromParent()
		this.geometry.dispose()

		const map = this.uniforms.uMap.value

		if (map && map !== white) {
			map.dispose()
		}

		this.material.dispose()
	}
}

const tempA = new THREE.Vector3()
const tempB = new THREE.Vector3()
const tempAxisA = new THREE.Vector3()
const tempAxisB = new THREE.Vector3()

/** Bent along each attachment's X axis by its curve size. Width lies along their Y axes. */
class BeamRuntime {
	readonly ribbon: Ribbon
	private readonly source: BeamSource
	private readonly sections: Section[]

	constructor(source: BeamSource) {
		this.source = source
		this.ribbon = new Ribbon(source, source.segments + 1)
		this.sections = Array.from({ length: source.segments + 1 }, () => ({
			center: new THREE.Vector3(),
			side: new THREE.Vector3(),
			tangent: new THREE.Vector3(),
			u: 0,
			t: 0,
		}))
	}

	update(from: THREE.Matrix4, to: THREE.Matrix4, scale: number, time: number) {
		const source = this.source
		const p0 = tempA.setFromMatrixPosition(from)
		const p3 = tempB.setFromMatrixPosition(to)
		const p1 = new THREE.Vector3()
			.setFromMatrixColumn(from, 0)
			.normalize()
			.multiplyScalar(source.curve[0] * scale)
			.add(p0)
		const p2 = new THREE.Vector3()
			.setFromMatrixColumn(to, 0)
			.normalize()
			.multiplyScalar(-source.curve[1] * scale)
			.add(p3)
		const upA = tempAxisA.setFromMatrixColumn(from, 1).normalize()
		const upB = tempAxisB.setFromMatrixColumn(to, 1).normalize()

		let distance = 0
		let previous: Section | null = null

		for (const [i, section] of this.sections.entries()) {
			const t = i / source.segments
			const s = 1 - t

			section.center
				.copy(p0)
				.multiplyScalar(s * s * s)
				.addScaledVector(p1, 3 * s * s * t)
				.addScaledVector(p2, 3 * s * t * t)
				.addScaledVector(p3, t * t * t)

			section.tangent
				.copy(p1)
				.sub(p0)
				.multiplyScalar(3 * s * s)
				.addScaledVector(p2.clone().sub(p1), 6 * s * t)
				.addScaledVector(p3.clone().sub(p2), 3 * t * t)

			if (section.tangent.lengthSq() < 1e-10) {
				section.tangent.copy(p3).sub(p0)
			}

			section.tangent.normalize()

			const width = (source.width[0] + (source.width[1] - source.width[0]) * t) * scale
			section.side.copy(upA).lerp(upB, t)
			section.side.addScaledVector(section.tangent, -section.side.dot(section.tangent))

			if (section.side.lengthSq() < 1e-10) {
				section.side.set(0, 1, 0)
			}

			section.side.normalize().multiplyScalar(width / 2)

			if (previous) {
				distance += section.center.distanceTo(previous.center)
			}

			// Stretch fits repeats along it. The others repeat every so many studs.
			section.u =
				source.textureMode === 0
					? t * source.textureLength
					: distance / (source.textureLength * scale)
			section.t = t
			previous = section
		}

		this.ribbon.offset = time * source.textureSpeed
		this.ribbon.draw(this.sections)
	}
}

/** Colour, transparency and width follow each point's age. */
class TrailRuntime {
	readonly ribbon: Ribbon
	private readonly source: TrailSource
	private readonly points: Array<{ a: THREE.Vector3; b: THREE.Vector3; age: number; stamp: number }> = []
	private travelled = 0

	constructor(source: TrailSource) {
		this.source = source
		this.ribbon = new Ribbon(source, 256)
	}

	clear() {
		this.points.length = 0
		this.travelled = 0
	}

	update(from: THREE.Matrix4, to: THREE.Matrix4, scale: number, dt: number) {
		const source = this.source
		const a = new THREE.Vector3().setFromMatrixPosition(from)
		const b = new THREE.Vector3().setFromMatrixPosition(to)

		for (const point of this.points) {
			point.age += dt
		}

		while (this.points[0] && this.points[0].age >= source.lifetime) {
			this.points.shift()
		}

		const last = this.points.at(-1)
		const moved = last ? Math.max(last.a.distanceTo(a), last.b.distanceTo(b)) : Infinity

		if (moved >= source.minLength * scale) {
			if (last) {
				this.travelled += last.a.clone().add(last.b).distanceTo(a.clone().add(b)) / 2
			}

			this.points.push({ a, b, age: 0, stamp: this.travelled })

			if (this.points.length > 255) {
				this.points.shift()
			}
		}

		const path = [{ a, b, age: 0, stamp: this.travelled }, ...this.points.toReversed()]
		const sections: Section[] = []
		let distance = 0

		for (const [i, point] of path.entries()) {
			const center = point.a.clone().add(point.b).multiplyScalar(0.5)
			// Each point before this one made a section, so this is the one before.
			const previous = sections.at(-1)

			if (previous) {
				const step = center.distanceTo(previous.center)

				if (source.maxLength > 0 && distance + step > source.maxLength * scale) {
					break
				}

				distance += step
			}

			const t = point.age / source.lifetime
			const next = path[i + 1] ?? path[i - 1]
			const tangent = next
				? next.a.clone().add(next.b).multiplyScalar(0.5).sub(center)
				: new THREE.Vector3(0, 1, 0)

			if (i > 0 && path[i + 1] === undefined) {
				tangent.negate()
			}

			sections.push({
				center,
				side: point.b
					.clone()
					.sub(point.a)
					.multiplyScalar(0.5 * Math.max(0, evaluate(source.widthScale, t, 0))),
				tangent: tangent.lengthSq() > 1e-10 ? tangent.normalize() : new THREE.Vector3(0, 1, 0),
				u: 0,
				t,
			})
		}

		const total = distance || 1

		let along = 0
		let previous: Section | null = null

		for (const [i, section] of sections.entries()) {
			if (previous) {
				along += section.center.distanceTo(previous.center)
			}

			const stamp = path[i]?.stamp ?? 0
			previous = section
			section.u =
				source.textureMode === 0
					? (along / total) * source.textureLength
					: source.textureMode === 1
						? along / (source.textureLength * scale)
						: stamp / (source.textureLength * scale)
		}

		this.ribbon.draw(sections)
	}
}

/** How much a light of brightness 1 at the avatar tints it, fitted to Roblox's pictures. */
const LIGHT_TINT = Math.PI * 0.55
/** Brighter lights tint no more in Roblox's pictures. */
const MAX_BRIGHTNESS = 1
/** About half an avatar's height. */
const BODY_RADIUS = 2

export class AccessoryEffects {
	private readonly emitters: Array<{ emitter: Emitter; source: EmitterSource }> = []
	private readonly lights: Array<{ light: THREE.AmbientLight; source: LightSource }> = []
	private readonly ribbons: Array<{
		runtime: BeamRuntime | TrailRuntime
		source: BeamSource | TrailSource
	}> = []
	private last = 0
	private time = 0
	private ahead = 0

	constructor(sources: EffectSource[], parent: THREE.Object3D) {
		for (const source of sources) {
			if (source.kind === "particles") {
				const emitter = new Emitter(source)
				parent.add(emitter.mesh)
				this.emitters.push({ emitter, source })
			} else if (source.kind === "beam" || source.kind === "trail") {
				const runtime = source.kind === "beam" ? new BeamRuntime(source) : new TrailRuntime(source)
				parent.add(runtime.ribbon.mesh)
				this.ribbons.push({ runtime, source })
			} else {
				// Roblox's pictures light from a coarse grid, which tints the whole body alike, however it faces.
				const light = new THREE.AmbientLight(source.color.clone().convertSRGBToLinear(), 0)
				parent.add(light)
				this.lights.push({ light, source })
			}
		}
	}

	private place(out: THREE.Matrix4, local: THREE.Matrix4, handle: THREE.Matrix4, scale: number) {
		out.copy(local)
		out.elements[12] *= scale
		out.elements[13] *= scale
		out.elements[14] *= scale
		return out.premultiply(handle)
	}

	/** At the next update, the particles start over and run `frames` frames of 1/60 s where they are then. Trails start empty. */
	fastForward(frames: number) {
		this.ahead = frames
	}

	/** `handle` is the Handle's place in the avatar's space without scale. `centre` is the body's, and lights tint by how near they are to it. */
	update(handle: THREE.Matrix4, scale: number, visible: boolean, centre: THREE.Vector3) {
		const now = performance.now() / 1000
		// After a pause the preview catches up gently instead of in one jump.
		const dt = this.last ? Math.min(0.1, now - this.last) : 0
		this.last = now
		this.time += visible ? dt : 0

		for (const { runtime, source } of this.ribbons) {
			runtime.ribbon.mesh.visible = visible
			const from = this.place(new THREE.Matrix4(), source.from, handle, scale)
			const to = this.place(new THREE.Matrix4(), source.to, handle, scale)

			// Roblox runs only particle effects ahead, so a trail starts with no history.
			if (this.ahead && runtime instanceof TrailRuntime) {
				runtime.clear()
			}

			runtime.update(from, to, scale, runtime instanceof BeamRuntime ? this.time : visible ? dt : 0)
		}

		for (const { emitter, source } of this.emitters) {
			emitter.mesh.visible = visible
			this.place(tempMatrix, source.local, handle, scale)

			if (this.ahead) {
				emitter.fastForward(visible ? this.ahead : 0, 1 / 60, tempMatrix, scale)
			} else {
				emitter.update(visible ? dt : 0, tempMatrix, scale)
			}
		}

		this.ahead = 0

		for (const { light, source } of this.lights) {
			light.visible = visible
			this.place(tempMatrix, source.local, handle, scale)
			tempVector.setFromMatrixPosition(tempMatrix)
			toCentre.subVectors(centre, tempVector)

			const distance = toCentre.length()
			let shining = true

			if (source.type === "spot") {
				tempQuat.setFromRotationMatrix(tempMatrix)
				spotDirection.copy(source.direction).applyQuaternion(tempQuat)

				// The cone has to reach some of the body, not its middle.
				const spread =
					THREE.MathUtils.degToRad(source.angle / 2) +
					Math.asin(Math.min(1, BODY_RADIUS / distance))
				shining = spotDirection.angleTo(toCentre) <= spread
			}

			const reach = Math.max(0, 1 - distance / source.range) ** 2
			light.intensity = shining ? LIGHT_TINT * Math.min(source.brightness, MAX_BRIGHTNESS) * reach : 0
		}
	}

	dispose() {
		for (const { emitter } of this.emitters) {
			emitter.dispose()
		}

		for (const { runtime } of this.ribbons) {
			runtime.ribbon.dispose()
		}

		for (const { light } of this.lights) {
			light.removeFromParent()
			light.dispose()
		}

		this.emitters.length = 0
		this.lights.length = 0
		this.ribbons.length = 0
	}
}
