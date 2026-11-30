// Geometry as Roblox stores it in models, meshes and animations.

/** Position xyz, then a row-major 3x3 rotation. */
export type CFrameTuple = readonly [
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

/** x, y, z, w. */
export type QuatTuple = readonly [number, number, number, number]

export type Vector3Tuple = readonly [number, number, number]

/** x, y, width, height. */
export type UVBox = readonly [number, number, number, number]

/** 0 to 255. */
export type RGB = readonly [number, number, number]
