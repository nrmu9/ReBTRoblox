// Skinning AutoSkin clothing from the body it was fitted to, as Roblox's automatic skinning transfer does.

/** A body mesh in the space the clothing was fitted in, its skin as indices into one bone list for the whole body. */
export interface SkinSource {
	positions: ArrayLike<number>
	faces: ArrayLike<number>
	/** 4 per vertex. */
	skinIndices: ArrayLike<number>
	skinWeights: ArrayLike<number>
}

/** Points over the body's surface, each with up to 4 bones. */
export interface BodySurface {
	positions: Float32Array
	bones: Int32Array
	weights: Float32Array
}

export interface TransferredSkin {
	skinIndices: Uint16Array
	skinWeights: Float32Array
}

/** Studs between the surface's points. Finer than the body's own triangles, so a vertex finds the surface and not a far corner. */
export const SURFACE_SPACING = 0.12
/** How far past the nearest body point, in studs, a vertex still takes weight from. It keeps neighbours from tearing apart at joints. */
export const SKIN_REACH = 0.2

/** Up to 4 strongest bones of the sums, normalized, into the slots at `at`. */
const keepStrongest = (
	sums: Float32Array,
	touched: number[],
	bones: { [index: number]: number },
	weights: { [index: number]: number },
	at: number,
) => {
	let kept = 0

	for (let slot = 0; slot < 4; slot++) {
		let best = -1

		for (const bone of touched) {
			if ((sums[bone] ?? 0) > (best === -1 ? 0 : (sums[best] ?? 0))) {
				best = bone
			}
		}

		if (best === -1) {
			break
		}

		bones[at + slot] = best
		weights[at + slot] = sums[best] ?? 0
		kept += sums[best] ?? 0
		sums[best] = 0
	}

	for (let slot = at; slot < at + 4; slot++) {
		weights[slot] = kept > 0 ? (weights[slot] ?? 0) / kept : 0
	}

	for (const bone of touched) {
		sums[bone] = 0
	}
	touched.length = 0
}

/** The body's triangles filled with points no farther apart than `spacing`, each skinned as the triangle is there. */
export const sampleSurface = (
	sources: readonly SkinSource[],
	boneCount: number,
	spacing = SURFACE_SPACING,
): BodySurface => {
	const positions: number[] = []
	const bones: number[] = []
	const weights: number[] = []
	const sums = new Float32Array(boneCount)
	const touched: number[] = []
	const slots = [0, 0, 0, 0]
	const slotWeights = [0, 0, 0, 0]

	for (const source of sources) {
		const p = source.positions
		const add = (vertex: number, share: number) => {
			for (let k = vertex * 4; k < vertex * 4 + 4; k++) {
				const weight = (source.skinWeights[k] ?? 0) * share
				const bone = source.skinIndices[k] ?? 0

				if (weight > 0 && bone < boneCount) {
					if (!touched.includes(bone)) {
						touched.push(bone)
					}
					sums[bone] = (sums[bone] ?? 0) + weight
				}
			}
		}

		const push = () => {
			slots.fill(-1)
			slotWeights.fill(0)
			keepStrongest(sums, touched, slots, slotWeights, 0)
			bones.push(...slots)
			weights.push(...slotWeights)
		}

		// Corners once each. Triangles only add the points between them.
		for (let vertex = 0; vertex < p.length / 3; vertex++) {
			positions.push(p[vertex * 3] ?? 0, p[vertex * 3 + 1] ?? 0, p[vertex * 3 + 2] ?? 0)
			add(vertex, 1)
			push()
		}

		const edge = (i: number, j: number) =>
			Math.hypot(
				(p[i * 3] ?? 0) - (p[j * 3] ?? 0),
				(p[i * 3 + 1] ?? 0) - (p[j * 3 + 1] ?? 0),
				(p[i * 3 + 2] ?? 0) - (p[j * 3 + 2] ?? 0),
			)

		for (let f = 0; f + 2 < source.faces.length; f += 3) {
			let a = source.faces[f] ?? 0
			let b = source.faces[f + 1] ?? 0
			let c = source.faces[f + 2] ?? 0

			// Stepping along the two edges off the longest keeps a sliver to a line of points.
			const ab = edge(a, b)
			const bc = edge(b, c)
			const ca = edge(c, a)
			if (ab >= bc && ab >= ca) {
				;[a, b, c] = [c, a, b]
			} else if (ca >= ab && ca >= bc) {
				;[a, b, c] = [b, c, a]
			}

			const stepsB = Math.min(64, Math.max(1, Math.ceil(edge(a, b) / spacing)))
			const stepsC = Math.min(64, Math.max(1, Math.ceil(edge(a, c) / spacing)))

			for (let i = 0; i <= stepsB; i++) {
				for (let j = 0; i * stepsC + j * stepsB <= stepsB * stepsC; j++) {
					if ((i === 0 || i === stepsB) && (j === 0 || j === stepsC)) {
						continue
					}

					const u = i / stepsB
					const v = j / stepsC
					const w = Math.max(0, 1 - u - v)

					for (let axis = 0; axis < 3; axis++) {
						positions.push(
							(p[a * 3 + axis] ?? 0) * w +
								(p[b * 3 + axis] ?? 0) * u +
								(p[c * 3 + axis] ?? 0) * v,
						)
					}

					add(a, w)
					add(b, u)
					add(c, v)
					push()
				}
			}
		}
	}

	return {
		positions: Float32Array.from(positions),
		bones: Int32Array.from(bones),
		weights: Float32Array.from(weights),
	}
}

/** Surface points bucketed by cell, so a lookup only visits the cells around a point. */
class PointGrid {
	declare positions: ArrayLike<number>
	declare cell: number
	declare min: number[]
	declare size: number[]
	declare starts: Int32Array
	declare items: Int32Array

	constructor(positions: ArrayLike<number>, cell: number) {
		const count = Math.floor(positions.length / 3)
		const min = [Infinity, Infinity, Infinity]
		const max = [-Infinity, -Infinity, -Infinity]

		for (let i = 0; i < count * 3; i++) {
			const axis = i % 3
			min[axis] = Math.min(min[axis] ?? 0, positions[i] ?? 0)
			max[axis] = Math.max(max[axis] ?? 0, positions[i] ?? 0)
		}

		this.positions = positions
		this.min = min.map((value) => (Number.isFinite(value) ? value : 0))
		const extent = Math.max(
			...max.map((value, axis) => (Number.isFinite(value) ? value - (this.min[axis] ?? 0) : 0)),
		)
		// A huge body gets bigger cells rather than millions of them.
		this.cell = Math.max(cell, extent / 96)
		this.size = max.map((value, axis) =>
			Number.isFinite(value) ? Math.floor((value - (this.min[axis] ?? 0)) / this.cell) + 1 : 1,
		)

		const [sx = 1, sy = 1, sz = 1] = this.size
		const cells = new Int32Array(count)
		const starts = new Int32Array(sx * sy * sz + 1)

		for (let i = 0; i < count; i++) {
			const cx = this.coord(positions[i * 3] ?? 0, 0)
			const cy = this.coord(positions[i * 3 + 1] ?? 0, 1)
			const cz = this.coord(positions[i * 3 + 2] ?? 0, 2)
			const cell = (cx * sy + cy) * sz + cz
			cells[i] = cell
			starts[cell + 1] = (starts[cell + 1] ?? 0) + 1
		}

		for (let cell = 0; cell < sx * sy * sz; cell++) {
			starts[cell + 1] = (starts[cell + 1] ?? 0) + (starts[cell] ?? 0)
		}

		const filled = starts.slice(0, -1)
		const items = new Int32Array(count)

		for (let i = 0; i < count; i++) {
			const cell = cells[i] ?? 0
			items[filled[cell] ?? 0] = i
			filled[cell] = (filled[cell] ?? 0) + 1
		}

		this.starts = starts
		this.items = items
	}

	coord(value: number, axis: number) {
		const size = this.size[axis] ?? 1
		return Math.min(size - 1, Math.max(0, Math.floor((value - (this.min[axis] ?? 0)) / this.cell)))
	}

	/** How far a point is from a cell along one axis. 0 inside it. */
	gap(value: number, index: number, axis: number) {
		const low = (this.min[axis] ?? 0) + index * this.cell
		return Math.max(0, low - value, value - low - this.cell)
	}

	/**
	 * Calls back with each point and its squared distance. Covers cells up to `ring` around the point, or only that ring.
	 * Skips cells farther than `within`.
	 */
	visit(
		x: number,
		y: number,
		z: number,
		ring: number,
		shellOnly: boolean,
		callback: (index: number, distance: number) => void,
		within = Infinity,
	) {
		const [sx = 1, sy = 1, sz = 1] = this.size
		const cx = this.coord(x, 0)
		const cy = this.coord(y, 1)
		const cz = this.coord(z, 2)
		const positions = this.positions
		const reach = within * within

		for (
			let ix = Math.max(cx - ring, this.coord(x - within, 0));
			ix <= Math.min(sx - 1, cx + ring, this.coord(x + within, 0));
			ix++
		) {
			const gx = this.gap(x, ix, 0) ** 2

			for (
				let iy = Math.max(cy - ring, this.coord(y - within, 1));
				iy <= Math.min(sy - 1, cy + ring, this.coord(y + within, 1));
				iy++
			) {
				const gy = gx + this.gap(y, iy, 1) ** 2
				if (gy > reach) {
					continue
				}

				for (
					let iz = Math.max(cz - ring, this.coord(z - within, 2));
					iz <= Math.min(sz - 1, cz + ring, this.coord(z + within, 2));
					iz++
				) {
					if (
						(shellOnly &&
							Math.max(Math.abs(ix - cx), Math.abs(iy - cy), Math.abs(iz - cz)) !== ring) ||
						gy + this.gap(z, iz, 2) ** 2 > reach
					) {
						continue
					}

					const cell = (ix * sy + iy) * sz + iz
					for (let at = this.starts[cell] ?? 0; at < (this.starts[cell + 1] ?? 0); at++) {
						const index = this.items[at] ?? 0
						const dx = (positions[index * 3] ?? 0) - x
						const dy = (positions[index * 3 + 1] ?? 0) - y
						const dz = (positions[index * 3 + 2] ?? 0) - z
						callback(index, dx * dx + dy * dy + dz * dz)
					}
				}
			}
		}
	}
}

/** The surface's points merged by cells of `spacing`. Each is the mean of its points with their bones summed, plus the point nearest that mean. */
export const coarsen = (
	surface: BodySurface,
	spacing: number,
	boneCount: number,
): BodySurface & { nearest: Int32Array } => {
	const cells = new Map<string, number[]>()
	const p = surface.positions

	for (let i = 0; i < p.length / 3; i++) {
		const key = `${Math.floor((p[i * 3] ?? 0) / spacing)},${Math.floor((p[i * 3 + 1] ?? 0) / spacing)},${Math.floor((p[i * 3 + 2] ?? 0) / spacing)}`
		let list = cells.get(key)
		if (!list) {
			list = []
			cells.set(key, list)
		}
		list.push(i)
	}

	const positions = new Float32Array(cells.size * 3)
	const bones = new Int32Array(cells.size * 4).fill(-1)
	const weights = new Float32Array(cells.size * 4)
	const nearest = new Int32Array(cells.size)
	const sums = new Float32Array(boneCount)
	const touched: number[] = []
	let at = 0

	for (const list of cells.values()) {
		for (const i of list) {
			for (let axis = 0; axis < 3; axis++) {
				positions[at * 3 + axis] =
					(positions[at * 3 + axis] ?? 0) + (p[i * 3 + axis] ?? 0) / list.length
			}

			for (let k = i * 4; k < i * 4 + 4; k++) {
				const bone = surface.bones[k] ?? -1
				if (bone >= 0 && (surface.weights[k] ?? 0) > 0) {
					if (!touched.includes(bone)) {
						touched.push(bone)
					}
					sums[bone] = (sums[bone] ?? 0) + (surface.weights[k] ?? 0)
				}
			}
		}

		let best = Infinity
		for (const i of list) {
			let distance = 0
			for (let axis = 0; axis < 3; axis++) {
				distance += ((p[i * 3 + axis] ?? 0) - (positions[at * 3 + axis] ?? 0)) ** 2
			}
			if (distance < best) {
				best = distance
				nearest[at] = i
			}
		}

		keepStrongest(sums, touched, bones, weights, at * 4)
		at += 1
	}

	return { positions, bones, weights, nearest }
}

/** Points farther apart than the fine surface's, for vertices hanging far from the body, where weights change slowly. */
const COARSE_SPACING = 0.3
/** From this far off the body, a vertex starts blending over to the coarse surface. It is fully there by FAR + BAND. */
const FAR = 0.35
const BAND = 0.15

/** Nearest-point search and falloff gathering over one surface. */
class SurfaceSearch {
	declare surface: BodySurface
	declare grid: PointGrid
	declare sums: Float32Array
	declare touched: number[]
	declare reach: number
	declare maxRing: number
	nearest = Infinity
	nearestIndex = -1
	closest = 0
	farthest = 0

	constructor(surface: BodySurface, boneCount: number, reach: number) {
		this.surface = surface
		this.grid = new PointGrid(surface.positions, reach * 1.5)
		this.sums = new Float32Array(boneCount)
		this.touched = []
		this.reach = reach
		this.maxRing = Math.max(...this.grid.size)
	}

	findNearest = (index: number, distance: number) => {
		if (distance < this.nearest) {
			this.nearest = distance
			this.nearestIndex = index
		}
	}

	gather = (index: number, distance: number) => {
		if (distance >= this.farthest) {
			return
		}

		const t = Math.max(0, (Math.sqrt(distance) - this.closest) / this.reach)
		const falloff = (1 - t * t) ** 2
		const { bones, weights } = this.surface

		for (let k = index * 4; k < index * 4 + 4; k++) {
			const weight = weights[k] ?? 0
			const bone = bones[k] ?? -1

			if (weight > 0 && bone >= 0) {
				if (!this.touched.includes(bone)) {
					this.touched.push(bone)
				}
				this.sums[bone] = (this.sums[bone] ?? 0) + falloff * weight
			}
		}
	}

	/** Distance to the nearest point. The last vertex's nearest bounds the search, as neighbouring vertices come in order. */
	distanceTo(x: number, y: number, z: number, cap = Infinity) {
		const p = this.surface.positions
		const grid = this.grid

		if (this.nearestIndex === -1) {
			this.nearest = Infinity
			for (let ring = 0; ring <= this.maxRing; ring++) {
				grid.visit(x, y, z, ring, true, this.findNearest, Math.sqrt(this.nearest))

				// Anything in a farther ring is at least this far away.
				if (this.nearest <= (ring * grid.cell) ** 2) {
					break
				}
			}
		} else {
			const i = this.nearestIndex
			this.nearest =
				((p[i * 3] ?? 0) - x) ** 2 + ((p[i * 3 + 1] ?? 0) - y) ** 2 + ((p[i * 3 + 2] ?? 0) - z) ** 2
			const bound = Math.min(cap, Math.sqrt(this.nearest))
			grid.visit(x, y, z, Math.floor(bound / grid.cell) + 1, false, this.findNearest, bound)
		}

		return Math.sqrt(this.nearest)
	}

	/** Adds the falloff-weighted bones of the points within reach past `closest` into `into`, as a share of `share`. */
	gatherInto(
		x: number,
		y: number,
		z: number,
		closest: number,
		into: Float32Array,
		touched: number[],
		share: number,
	) {
		this.closest = closest
		this.farthest = (closest + this.reach) ** 2
		this.grid.visit(
			x,
			y,
			z,
			Math.floor((closest + this.reach) / this.grid.cell) + 1,
			false,
			this.gather,
			closest + this.reach,
		)

		let total = 0
		for (const bone of this.touched) {
			total += this.sums[bone] ?? 0
		}

		for (const bone of this.touched) {
			if (!touched.includes(bone)) {
				touched.push(bone)
			}
			into[bone] = (into[bone] ?? 0) + (total > 0 ? ((this.sums[bone] ?? 0) * share) / total : 0)
			this.sums[bone] = 0
		}
		this.touched.length = 0
	}
}

/**
 * Each vertex takes the bones of the body surface nearest it, blended over the points up to `reach` farther,
 * each weighing less the farther it is past the nearest.
 */
export const transferSkin = (
	positions: ArrayLike<number>,
	surface: BodySurface,
	boneCount: number,
	reach = SKIN_REACH,
): TransferredSkin => {
	const count = Math.floor(positions.length / 3)
	const skinIndices = new Uint16Array(count * 4)
	const skinWeights = new Float32Array(count * 4)

	if (surface.positions.length === 0) {
		return { skinIndices, skinWeights }
	}

	const fine = new SurfaceSearch(surface, boneCount, reach)
	const coarseSurface = coarsen(surface, COARSE_SPACING, boneCount)
	const coarse = new SurfaceSearch(coarseSurface, boneCount, reach)
	const sums = new Float32Array(boneCount)
	const touched: number[] = []
	const slots = new Int32Array(4)

	const done = new Map<string, number>()

	for (let i = 0; i < count; i++) {
		const x = positions[i * 3] ?? 0
		const y = positions[i * 3 + 1] ?? 0
		const z = positions[i * 3 + 2] ?? 0

		// Vertices split at seams share a position, and so share their weights.
		const key = `${x},${y},${z}`
		const same = done.get(key)
		if (same !== undefined) {
			skinIndices.copyWithin(i * 4, same * 4, same * 4 + 4)
			skinWeights.copyWithin(i * 4, same * 4, same * 4 + 4)
			continue
		}
		done.set(key, i)

		// The coarse surface is within its spacing of the fine one, so it says when the fine one isn't needed.
		const rough = coarse.distanceTo(x, y, z)
		let closest = rough

		if (rough - COARSE_SPACING < FAR + BAND) {
			// The fine point standing for the nearest coarse one bounds the fine search.
			const at = coarseSurface.nearest[coarse.nearestIndex] ?? 0
			const bound = Math.hypot(
				(surface.positions[at * 3] ?? 0) - x,
				(surface.positions[at * 3 + 1] ?? 0) - y,
				(surface.positions[at * 3 + 2] ?? 0) - z,
			)
			closest = fine.distanceTo(x, y, z, bound)
		}
		const share = Math.min(1, Math.max(0, (closest - FAR) / BAND))

		if (share < 1) {
			fine.gatherInto(x, y, z, closest, sums, touched, 1 - share)
		}
		if (share > 0) {
			coarse.gatherInto(x, y, z, closest, sums, touched, share)
		}

		slots.fill(-1)
		keepStrongest(sums, touched, slots, skinWeights.subarray(i * 4, i * 4 + 4), 0)

		for (let slot = 0; slot < 4; slot++) {
			skinIndices[i * 4 + slot] = Math.max(0, slots[slot] ?? 0)
		}
	}

	return { skinIndices, skinWeights }
}
