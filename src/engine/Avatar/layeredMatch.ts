/** How far apart, in uv, a render vertex and its mesh vertex may be. The render rounds its uvs. */
const UV_TOLERANCE = 0.005
/** Uvs this close are the same uv. The render writes 6 decimals. */
const UV_SAME = 1e-5

/**
 * The mesh vertex of each render vertex, by uv, when the render split and reordered the mesh's vertices.
 * Vertices sharing a uv, as mirrored halves do, go to the one nearest in position. Null if any has no match.
 */
export const matchVerticesByUv = (
	meshUvs: ArrayLike<number>,
	meshPositions: ArrayLike<number>,
	groupUvs: ArrayLike<number>,
	/** The render's vertices, already in the mesh's space. */
	groupPositions: ArrayLike<number>,
): number[] | null => {
	const cellOf = (u: number, v: number) => `${Math.floor(u / UV_TOLERANCE)},${Math.floor(v / UV_TOLERANCE)}`
	const cells = new Map<string, number[]>()

	for (let i = 0; i < meshUvs.length / 2; i++) {
		const key = cellOf(meshUvs[i * 2] ?? 0, meshUvs[i * 2 + 1] ?? 0)
		let list = cells.get(key)
		if (!list) {
			list = []
			cells.set(key, list)
		}
		list.push(i)
	}

	const mapping: number[] = []

	for (let i = 0; i < groupUvs.length / 2; i++) {
		const u = groupUvs[i * 2] ?? 0
		const v = groupUvs[i * 2 + 1] ?? 0
		const cu = Math.floor(u / UV_TOLERANCE)
		const cv = Math.floor(v / UV_TOLERANCE)

		let best = -1
		let bestUv = Infinity
		let bestDistance = Infinity

		for (let du = -1; du <= 1; du++) {
			for (let dv = -1; dv <= 1; dv++) {
				for (const j of cells.get(`${cu + du},${cv + dv}`) ?? []) {
					const uvDistance = Math.max(
						Math.abs((meshUvs[j * 2] ?? 0) - u),
						Math.abs((meshUvs[j * 2 + 1] ?? 0) - v),
					)

					if (uvDistance > UV_TOLERANCE || uvDistance > bestUv + UV_SAME) {
						continue
					}

					const dx = (meshPositions[j * 3] ?? 0) - (groupPositions[i * 3] ?? 0)
					const dy = (meshPositions[j * 3 + 1] ?? 0) - (groupPositions[i * 3 + 1] ?? 0)
					const dz = (meshPositions[j * 3 + 2] ?? 0) - (groupPositions[i * 3 + 2] ?? 0)
					const distance = dx * dx + dy * dy + dz * dz

					// A closer uv wins. Among the same uv, the closer position.
					if (uvDistance < bestUv - UV_SAME || distance < bestDistance) {
						bestUv = Math.min(bestUv, uvDistance)
						bestDistance = distance
						best = j
					}
				}
			}
		}

		if (best === -1) {
			return null
		}

		mapping.push(best)
	}

	return mapping
}
