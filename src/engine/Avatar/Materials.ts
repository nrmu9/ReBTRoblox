import * as THREE from "three"
import type { Mesh } from "@/engine/Parser/MeshParser"
import type { Vector3Tuple } from "@/engine/types"

/** Enum.Material, as models store it. */
export enum Material {
	Plastic = 256,
	SmoothPlastic = 272,
	Neon = 288,
	Wood = 512,
	WoodPlanks = 528,
	Marble = 784,
	Basalt = 788,
	Slate = 800,
	CrackedLava = 804,
	Concrete = 816,
	Limestone = 820,
	Granite = 832,
	Pavement = 836,
	Brick = 848,
	Pebble = 864,
	Cobblestone = 880,
	Rock = 896,
	Sandstone = 912,
	CorrodedMetal = 1040,
	DiamondPlate = 1056,
	Foil = 1072,
	Metal = 1088,
	Grass = 1280,
	LeafyGrass = 1284,
	Sand = 1296,
	Fabric = 1312,
	Snow = 1328,
	Mud = 1344,
	Ground = 1360,
	Asphalt = 1376,
	Salt = 1392,
	Ice = 1536,
	Glacier = 1552,
	Glass = 1568,
	ForceField = 1584,
	Air = 1792,
	Water = 2048,
}

/** Pixels on a side of a generated tile. */
const SIZE = 512

/** One value per pixel of a tile, row by row from the top. */
type Field = Float32Array

/** Brightness that multiplies the part's colour, and height that bumps its normals. */
interface Pattern {
	shade: Field
	height: Field
}

interface Look {
	/** Studs a tile of the pattern covers. */
	studs: number
	roughness: number
	/** How far the height bumps the normals. */
	bump: number
	/** Draws the tile. A material without one only changes the shine. */
	draw?: (seed: number) => Pattern
}

const mod = (a: number, n: number) => ((a % n) + n) % n
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (edge0: number, edge1: number, x: number) => {
	const t = clamp01((x - edge0) / (edge1 - edge0))
	return t * t * (3 - 2 * t)
}

/** 0 to 1 for a lattice point. */
const hash = (x: number, y: number, seed: number) => {
	let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041)
	h = Math.imul(h ^ (h >>> 13), 1274126177)
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Smooth value noise over a lattice that wraps every px by py cells. */
const noise = (x: number, y: number, px: number, py: number, seed: number) => {
	const x0 = Math.floor(x)
	const y0 = Math.floor(y)
	const fx = x - x0
	const fy = y - y0
	const sx = fx * fx * (3 - 2 * fx)
	const sy = fy * fy * (3 - 2 * fy)
	const xa = mod(x0, px)
	const xb = mod(x0 + 1, px)
	const ya = mod(y0, py)
	const yb = mod(y0 + 1, py)
	const a = hash(xa, ya, seed)
	const b = hash(xb, ya, seed)
	const c = hash(xa, yb, seed)
	const d = hash(xb, yb, seed)
	return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

/** Fractal noise over the tile, about 0 to 1. cx and cy cells across for the first octave. */
const fbm = (u: number, v: number, cx: number, cy: number, octaves: number, seed: number) => {
	let sum = 0
	let amp = 1
	let norm = 0

	for (let o = 0; o < octaves; o++) {
		const px = cx << o
		const py = cy << o
		sum += noise(u * px, v * py, px, py, seed + o) * amp
		norm += amp
		amp *= 0.5
	}

	return sum / norm
}

interface Cell {
	/** Distance to the nearest point, in cells. */
	f1: number
	/** Distance to the second nearest. */
	f2: number
	/** 0 to 1, the same across one cell. */
	id: number
}

/** Cellular noise with n by n jittered points that wraps over the tile. */
const cells = (u: number, v: number, n: number, seed: number, out: Cell) => {
	const x = u * n
	const y = v * n
	const ix = Math.floor(x)
	const iy = Math.floor(y)
	out.f1 = 9
	out.f2 = 9

	for (let dy = -1; dy <= 1; dy++) {
		for (let dx = -1; dx <= 1; dx++) {
			const cx = mod(ix + dx, n)
			const cy = mod(iy + dy, n)
			const ox = ix + dx + hash(cx, cy, seed) - x
			const oy = iy + dy + hash(cx, cy, seed + 1) - y
			const d = Math.sqrt(ox * ox + oy * oy)

			if (d < out.f1) {
				out.f2 = out.f1
				out.f1 = d
				out.id = hash(cx, cy, seed + 2)
			} else if (d < out.f2) {
				out.f2 = d
			}
		}
	}

	return out
}

/** A pattern from a function of tile coordinates, which returns shade and may set height. */
const paint = (fn: (u: number, v: number, out: { height: number }) => number): Pattern => {
	const shade = new Float32Array(SIZE * SIZE)
	const height = new Float32Array(SIZE * SIZE)
	const out = { height: 0 }

	for (let y = 0; y < SIZE; y++) {
		for (let x = 0; x < SIZE; x++) {
			out.height = 0
			const i = y * SIZE + x
			shade[i] = clamp01(fn(x / SIZE, y / SIZE, out))
			height[i] = out.height
		}
	}

	return { shade, height }
}

const cell: Cell = { f1: 0, f2: 0, id: 0 }

/** Wood grain running along u. */
const grain = (u: number, v: number, seed: number) => {
	const warp = fbm(u, v, 3, 6, 5, seed) * 6
	const line = Math.pow(1 - Math.abs(Math.sin(Math.PI * (v * 40 + warp))), 4)
	const fibre = fbm(u, v, 4, 160, 2, seed + 10)
	return 0.98 - 0.16 * line - 0.1 * fibre + 0.06 * (fbm(u, v, 2, 8, 3, seed + 20) - 0.5)
}

/** Rough stone: blotches and fine grit. */
const stone = (u: number, v: number, seed: number, base: number, contrast: number) =>
	base +
	contrast * (fbm(u, v, 4, 4, 5, seed) - 0.5) +
	0.12 * contrast * (hash(Math.floor(u * SIZE), Math.floor(v * SIZE), seed) - 0.5)

// Drawn here, as Roblox's own tiles are client files that the web doesn't serve for every material.
const LOOKS: Partial<Record<Material, Look>> = {
	[Material.Plastic]: {
		studs: 4,
		roughness: 1,
		bump: 0,
		draw: (seed) => paint((u, v) => 0.985 + 0.03 * (fbm(u, v, 64, 64, 2, seed) - 0.5)),
	},
	[Material.Wood]: {
		studs: 5,
		roughness: 1,
		bump: 1,
		draw: (seed) => paint((u, v, out) => (out.height = grain(u, v, seed))),
	},
	[Material.WoodPlanks]: {
		studs: 4,
		roughness: 1,
		bump: 2,
		draw: (seed) =>
			paint((u, v, out) => {
				const row = Math.floor(v * 4)
				const shift = hash(row, 0, seed)
				const along = mod(u * 2 + shift, 1)
				const plank = Math.floor(u * 2 + shift)
				const edge = Math.min(mod(v * 4, 1), 1 - mod(v * 4, 1), along * 2, (1 - along) * 2)
				const gap = smooth(0, 0.03, edge)
				out.height = gap
				return (grain(u, v, seed) + 0.1 * (hash(row, plank, seed + 3) - 0.5)) * (0.55 + 0.45 * gap)
			}),
	},
	[Material.Concrete]: {
		studs: 5,
		roughness: 1,
		bump: 0,
		draw: (seed) =>
			paint((u, v) => {
				const pit = smooth(
					0.3,
					0.15,
					cells(u, v, 160, seed, cell).f1 / (0.3 + 1.2 * Math.pow(cell.id, 3)),
				)
				return (
					0.76 +
					0.08 * (fbm(u, v, 3, 3, 5, seed + 5) - 0.5) +
					0.16 * (fbm(u, v, 256, 256, 1, seed + 3) - 0.5) -
					0.18 * pit
				)
			}),
	},
	[Material.Slate]: {
		studs: 6,
		roughness: 1,
		bump: 3,
		draw: (seed) =>
			paint((u, v, out) => {
				const layer = fbm(u, v, 3, 3, 5, seed)
				const step = Math.floor(layer * 6) / 6
				out.height = step
				return 0.5 + 0.45 * step + 0.1 * (fbm(u, v, 16, 16, 2, seed + 7) - 0.5)
			}),
	},
	[Material.Granite]: {
		studs: 4,
		roughness: 1,
		bump: 0.5,
		draw: (seed) =>
			paint((u, v, out) => {
				const speck = cells(u, v, 48, seed, cell).id
				const tone = speck < 0.25 ? 0.45 : speck > 0.8 ? 0.95 : 0.75
				out.height = tone
				return tone + 0.1 * (fbm(u, v, 4, 4, 4, seed + 3) - 0.5)
			}),
	},
	[Material.Marble]: {
		studs: 8,
		roughness: 0.6,
		bump: 0,
		draw: (seed) =>
			paint((u, v) => {
				const turb = fbm(u, v, 3, 3, 5, seed) * 6
				const vein = Math.pow(Math.abs(Math.sin(Math.PI * (u * 2 + v + turb))), 0.25)
				return 0.62 + 0.3 * vein + 0.06 * fbm(u, v, 8, 8, 3, seed + 4)
			}),
	},
	[Material.Basalt]: {
		studs: 8,
		roughness: 1,
		bump: 2,
		draw: (seed) =>
			paint((u, v, out) => {
				const crack = smooth(0, 0.08, cells(u, v, 6, seed, cell).f2 - cell.f1)
				out.height = crack
				return (
					(0.5 + 0.12 * cell.id + 0.12 * (fbm(u, v, 8, 8, 4, seed + 3) - 0.5)) * (0.6 + 0.4 * crack)
				)
			}),
	},
	[Material.CrackedLava]: {
		studs: 8,
		roughness: 1,
		bump: 2,
		draw: (seed) =>
			paint((u, v, out) => {
				const crack = 1 - smooth(0, 0.06, cells(u, v, 5, seed, cell).f2 - cell.f1)
				out.height = -crack
				return stone(u, v, seed, 0.45, 0.3) + 0.5 * crack
			}),
	},
	[Material.Rock]: {
		studs: 8,
		roughness: 1,
		bump: 3,
		draw: (seed) =>
			paint((u, v, out) => {
				const h = fbm(u, v, 3, 3, 6, seed)
				out.height = h
				return stone(u, v, seed, 0.7, 0.4)
			}),
	},
	[Material.Limestone]: {
		studs: 8,
		roughness: 1,
		bump: 1,
		draw: (seed) =>
			paint((u, v, out) => {
				const pit = cells(u, v, 24, seed, cell).f1 < 0.15 * cell.id ? 1 : 0
				out.height = -pit
				return stone(u, v, seed + 1, 0.86, 0.15) - 0.15 * pit
			}),
	},
	[Material.Sandstone]: {
		studs: 8,
		roughness: 1,
		bump: 1,
		draw: (seed) =>
			paint((u, v, out) => {
				const band = fbm(u, v, 2, 12, 4, seed)
				out.height = band
				return 0.72 + 0.2 * band + 0.06 * (fbm(u, v, 32, 32, 2, seed + 3) - 0.5)
			}),
	},
	[Material.Pavement]: {
		studs: 8,
		roughness: 1,
		bump: 2,
		draw: (seed) =>
			paint((u, v, out) => {
				const fu = mod(u * 2, 1)
				const fv = mod(v * 2, 1)
				const seam = smooth(0, 0.02, Math.min(fu, 1 - fu, fv, 1 - fv))
				out.height = seam
				return stone(u, v, seed, 0.78, 0.15) * (0.7 + 0.3 * seam)
			}),
	},
	[Material.Brick]: {
		studs: 4,
		roughness: 1,
		bump: 3,
		draw: (seed) =>
			paint((u, v, out) => {
				const row = Math.floor(v * 8)
				const x = u * 4 + (row % 2) * 0.5
				const brick = Math.floor(x)
				const edge = Math.min(mod(v * 8, 1), 1 - mod(v * 8, 1), mod(x, 1) / 2, (1 - mod(x, 1)) / 2)
				const mortar = 1 - smooth(0.04, 0.07, edge)
				out.height = 1 - mortar
				const face =
					0.68 +
					0.14 * (hash(mod(brick, 4), row, seed) - 0.5) +
					0.12 * (fbm(u, v, 8, 8, 4, seed) - 0.5)
				return face + (0.9 - face) * mortar
			}),
	},
	[Material.Pebble]: {
		studs: 3,
		roughness: 1,
		bump: 3,
		draw: (seed) =>
			paint((u, v, out) => {
				cells(u, v, 12, seed, cell)
				const pebble = smooth(0.02, 0.25, cell.f2 - cell.f1)
				out.height = pebble
				return (0.6 + 0.35 * cell.id) * (0.45 + 0.55 * pebble)
			}),
	},
	[Material.Cobblestone]: {
		studs: 6,
		roughness: 1,
		bump: 3,
		draw: (seed) =>
			paint((u, v, out) => {
				cells(u, v, 5, seed, cell)
				const stoneTop = smooth(0.02, 0.12, cell.f2 - cell.f1)
				out.height = stoneTop
				return (
					(0.62 + 0.25 * cell.id + 0.1 * (fbm(u, v, 8, 8, 3, seed + 3) - 0.5)) *
					(0.55 + 0.45 * stoneTop)
				)
			}),
	},
	[Material.CorrodedMetal]: {
		studs: 6,
		roughness: 0.8,
		bump: 1,
		draw: (seed) =>
			paint((u, v, out) => {
				const rust = smooth(0.45, 0.6, fbm(u, v, 3, 3, 5, seed))
				out.height = rust
				return 0.82 - 0.3 * rust + 0.1 * (fbm(u, v, 24, 24, 2, seed + 3) - 0.5)
			}),
	},
	[Material.DiamondPlate]: {
		studs: 4,
		roughness: 0.4,
		bump: 3,
		draw: (seed) =>
			paint((u, v, out) => {
				const row = Math.floor(v * 8)
				const x = mod(u * 8 + (row % 2) * 0.5, 1) - 0.5
				const y = mod(v * 8, 1) - 0.5
				const flip = row % 2 ? -1 : 1
				// A slanted ridge, alternating in each row.
				const a = (x * 0.7 + flip * y * 0.7) / 0.4
				const b = (flip * -x * 0.7 + y * 0.7) / 0.1
				const ridge = 1 - smooth(0.6, 1, a * a + b * b)
				out.height = ridge
				return 0.72 + 0.2 * ridge + 0.06 * (fbm(u, v, 2, 64, 2, seed) - 0.5)
			}),
	},
	[Material.Foil]: {
		studs: 10,
		roughness: 0.7,
		bump: 3,
		draw: (seed) =>
			paint((u, v, out) => {
				const fold = 1 - Math.abs(2 * fbm(u, v, 4, 4, 4, seed + 3) - 1)
				out.height = fold + 0.6 * (1 - Math.abs(2 * fbm(u, v, 12, 12, 3, seed + 5) - 1))
				return 0.9
			}),
	},
	[Material.Metal]: {
		studs: 4,
		roughness: 0.45,
		bump: 0,
		draw: (seed) =>
			paint((u, v) => {
				const brush = fbm(u, v, 2, 96, 3, seed)
				return 0.8 + 0.06 * (brush - 0.5)
			}),
	},
	[Material.Grass]: {
		studs: 4,
		roughness: 1,
		bump: 2,
		draw: (seed) =>
			paint((u, v, out) => {
				const blades = fbm(u, v, 48, 12, 3, seed)
				out.height = blades
				return 0.6 + 0.4 * blades + 0.1 * (fbm(u, v, 3, 3, 3, seed + 3) - 0.5)
			}),
	},
	[Material.LeafyGrass]: {
		studs: 4,
		roughness: 1,
		bump: 2,
		draw: (seed) =>
			paint((u, v, out) => {
				const leaves = smooth(0, 0.3, cells(u, v, 16, seed, cell).f2 - cell.f1)
				out.height = leaves
				return (0.6 + 0.35 * cell.id) * (0.6 + 0.4 * leaves)
			}),
	},
	[Material.Sand]: {
		studs: 4,
		roughness: 1,
		bump: 1,
		draw: (seed) =>
			paint((u, v, out) => {
				const ripple = fbm(u, v, 3, 8, 3, seed)
				out.height = ripple
				return (
					0.84 +
					0.08 * (ripple - 0.5) +
					0.12 * (hash(Math.floor(u * SIZE), Math.floor(v * SIZE), seed) - 0.5)
				)
			}),
	},
	[Material.Fabric]: {
		studs: 2,
		roughness: 1,
		bump: 2,
		draw: (seed) =>
			paint((u, v, out) => {
				const warp = Math.sin(Math.PI * u * 24)
				const weft = Math.sin(Math.PI * v * 24)
				const thread = Math.abs(warp * weft)
				out.height = thread
				return 0.78 + 0.14 * thread + 0.08 * (fbm(u, v, 8, 8, 3, seed) - 0.5)
			}),
	},
	[Material.Snow]: {
		studs: 6,
		roughness: 1,
		bump: 1,
		draw: (seed) =>
			paint((u, v, out) => {
				out.height = fbm(u, v, 4, 4, 5, seed)
				return 0.94 + 0.06 * (out.height - 0.5)
			}),
	},
	[Material.Mud]: {
		studs: 6,
		roughness: 0.8,
		bump: 2,
		draw: (seed) =>
			paint((u, v, out) => {
				out.height = fbm(u, v, 4, 4, 5, seed)
				return stone(u, v, seed, 0.66, 0.3)
			}),
	},
	[Material.Ground]: {
		studs: 6,
		roughness: 1,
		bump: 2,
		draw: (seed) =>
			paint((u, v, out) => {
				const grit = cells(u, v, 20, seed, cell).f1 < 0.2 * cell.id ? 1 : 0
				out.height = fbm(u, v, 4, 4, 4, seed) + 0.3 * grit
				return stone(u, v, seed, 0.72, 0.3) + 0.1 * grit
			}),
	},
	[Material.Asphalt]: {
		studs: 4,
		roughness: 1,
		bump: 1,
		draw: (seed) =>
			paint((u, v, out) => {
				const grit = hash(Math.floor(u * SIZE), Math.floor(v * SIZE), seed)
				out.height = grit
				return 0.7 + 0.2 * (grit - 0.5) + 0.1 * (fbm(u, v, 4, 4, 3, seed + 3) - 0.5)
			}),
	},
	[Material.Salt]: {
		studs: 4,
		roughness: 1,
		bump: 1,
		draw: (seed) =>
			paint((u, v, out) => {
				const crystal = cells(u, v, 32, seed, cell).id
				out.height = crystal
				return 0.88 + 0.12 * (crystal - 0.5)
			}),
	},
	[Material.Ice]: {
		studs: 8,
		roughness: 0.25,
		bump: 0.5,
		draw: (seed) =>
			paint((u, v, out) => {
				out.height = fbm(u, v, 3, 3, 4, seed)
				return 0.86 + 0.14 * out.height
			}),
	},
	[Material.Glacier]: {
		studs: 8,
		roughness: 0.3,
		bump: 1,
		draw: (seed) =>
			paint((u, v, out) => {
				const crack = smooth(0, 0.05, cells(u, v, 4, seed, cell).f2 - cell.f1)
				out.height = crack
				return (0.84 + 0.16 * fbm(u, v, 3, 3, 4, seed + 3)) * (0.85 + 0.15 * crack)
			}),
	},
	[Material.Glass]: {
		studs: 0,
		roughness: 0.15,
		bump: 0,
	},
}

/** The material's tile, or null for a material without one. */
export const materialPattern = (material: Material): Pattern | null =>
	LOOKS[material]?.draw?.(material) ?? null

/** Normals from a height field, as a normal map's rgba. */
const normalsOf = (height: Field, strength: number): Uint8ClampedArray => {
	const rgba = new Uint8ClampedArray(SIZE * SIZE * 4)
	const at = (x: number, y: number) => height[mod(y, SIZE) * SIZE + mod(x, SIZE)] ?? 0

	for (let y = 0; y < SIZE; y++) {
		for (let x = 0; x < SIZE; x++) {
			const nx = (at(x - 1, y) - at(x + 1, y)) * strength
			const ny = (at(x, y - 1) - at(x, y + 1)) * strength
			const len = Math.sqrt(nx * nx + ny * ny + 1)
			const i = (y * SIZE + x) * 4
			rgba[i] = ((nx / len) * 0.5 + 0.5) * 255
			rgba[i + 1] = ((ny / len) * 0.5 + 0.5) * 255
			rgba[i + 2] = ((1 / len) * 0.5 + 0.5) * 255
			rgba[i + 3] = 255
		}
	}

	return rgba
}

const greyOf = (shade: Field): Uint8ClampedArray => {
	const rgba = new Uint8ClampedArray(SIZE * SIZE * 4)

	for (let i = 0; i < shade.length; i++) {
		const value = (shade[i] ?? 0) * 255
		rgba[i * 4] = value
		rgba[i * 4 + 1] = value
		rgba[i * 4 + 2] = value
		rgba[i * 4 + 3] = 255
	}

	return rgba
}

const toTexture = (rgba: Uint8ClampedArray, colorSpace: THREE.ColorSpace = THREE.NoColorSpace) => {
	const texture = new THREE.DataTexture(rgba, SIZE, SIZE)
	texture.colorSpace = colorSpace
	texture.wrapS = THREE.RepeatWrapping
	texture.wrapT = THREE.RepeatWrapping
	texture.magFilter = THREE.LinearFilter
	texture.minFilter = THREE.LinearMipmapLinearFilter
	texture.generateMipmaps = true
	texture.needsUpdate = true
	texture.userData["shared"] = true
	return texture
}

export interface MaterialSurface {
	/** Multiplies the part's colour. */
	map: THREE.Texture | null
	normalMap: THREE.Texture | null
	roughness: number
	/** Studs one tile covers. 0 without a tile. */
	studs: number
}

const surfaces = new Map<Material, MaterialSurface>()

/** What a material adds to a bare part, shared by every part of that material. Null for nothing. */
export const materialSurface = (material: Material): MaterialSurface | null => {
	const look = LOOKS[material]

	if (!look) {
		return null
	}

	let surface = surfaces.get(material)

	if (!surface) {
		const pattern = materialPattern(material)

		surface = {
			map: pattern ? toTexture(greyOf(pattern.shade), THREE.SRGBColorSpace) : null,
			normalMap: pattern && look.bump > 0 ? toTexture(normalsOf(pattern.height, look.bump * 4)) : null,
			roughness: look.roughness,
			studs: pattern ? look.studs : 0,
		}

		surfaces.set(material, surface)
	}

	return surface
}

/**
 * The mesh with uvs that lay the material's tile over each face as Roblox does on parts:
 * flat from the face's main axis, in studs of the part's size, upright on the sides.
 */
export const materialUvs = (mesh: Mesh, size: Vector3Tuple, studs: number): Mesh => {
	const { vertices, normals } = mesh
	const uvs = new Float32Array((vertices.length / 3) * 2)

	for (let i = 0; i < vertices.length / 3; i++) {
		const x = (vertices[i * 3] ?? 0) * size[0]
		const y = (vertices[i * 3 + 1] ?? 0) * size[1]
		const z = (vertices[i * 3 + 2] ?? 0) * size[2]
		// Normals of a stretched shape lean toward its thin sides.
		const nx = (normals[i * 3] ?? 0) / size[0]
		const ny = (normals[i * 3 + 1] ?? 0) / size[1]
		const nz = (normals[i * 3 + 2] ?? 0) / size[2]
		const ax = Math.abs(nx)
		const ay = Math.abs(ny)
		const az = Math.abs(nz)

		let u: number
		let v: number

		if (ay >= ax && ay >= az) {
			u = -x
			v = ny > 0 ? z : -z
		} else if (ax >= az) {
			u = nx > 0 ? -z : z
			v = y
		} else {
			u = nz > 0 ? x : -x
			v = y
		}

		uvs[i * 2] = u / studs
		uvs[i * 2 + 1] = v / studs
	}

	return { ...mesh, uvs }
}
