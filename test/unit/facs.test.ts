import { test } from "node:test"
import assert from "node:assert/strict"
import * as THREE from "three"
import { parseFacs, FACS_AXES, type FacsAxis } from "@/engine/Parser/FacsParser"
import { RBXMeshParser, type Mesh, type MeshBone } from "@/engine/Parser/MeshParser"
import { RBXAnimationParser } from "@/engine/Parser/AnimationParser"
import { RBXInstance } from "@/engine/Parser/ModelParser"
import { RBXAnimator } from "@/engine/Avatar/Animator"
import {
	AvatarFace,
	bindToSurface,
	FaceAutoSkin,
	FaceFollower,
	FaceRig,
	rootsOf,
	type FaceSkinBone,
} from "@/engine/Avatar/FaceControls"

class Writer {
	bytes: number[] = []
	view = new DataView(new ArrayBuffer(8))

	private put(size: number) {
		for (let i = 0; i < size; i++) {
			this.bytes.push(this.view.getUint8(i))
		}
		return this
	}
	u8(n: number) {
		this.bytes.push(n)
		return this
	}
	u16(n: number) {
		this.view.setUint16(0, n, true)
		return this.put(2)
	}
	u32(n: number) {
		this.view.setUint32(0, n, true)
		return this.put(4)
	}
	u64(n: number) {
		this.view.setBigUint64(0, BigInt(n), true)
		return this.put(8)
	}
	f32(n: number) {
		this.view.setFloat32(0, n, true)
		return this.put(4)
	}
	str(s: string) {
		for (const char of s) {
			this.bytes.push(char.charCodeAt(0))
		}
		return this
	}
	append(other: Writer | Uint8Array) {
		this.bytes.push(...(other instanceof Writer ? other.bytes : other))
		return this
	}
	toArray() {
		return new Uint8Array(this.bytes)
	}
}

interface FacsSpec {
	bones: string[]
	controls: string[]
	pairs?: [number, number][]
	triples?: [number, number, number][]
	/** Row major, rows by bones and columns by controls then correctives. */
	values: Partial<Record<FacsAxis, number[]>>
	version?: 1 | 2
}

const facsBlob = ({ bones, controls, pairs = [], triples = [], values, version = 2 }: FacsSpec) => {
	const rows = bones.length
	const cols = controls.length + pairs.length + triples.length
	const matrices = new Writer()

	for (const axis of FACS_AXES) {
		const matrix = values[axis] ?? new Array<number>(rows * cols).fill(0)
		matrices.u16(version).u32(rows).u32(cols)

		if (version === 1) {
			matrix.forEach((x) => matrices.f32(x))
		} else {
			const min = Math.min(0, ...matrix)
			const max = Math.max(min + 1, ...matrix)
			matrices.f32(min).f32(max)
			matrix.forEach((x) => matrices.u16(Math.round(((x - min) / (max - min)) * 65535)))
		}
	}

	const boneNames = bones.map((x) => x + "\0").join("")
	const controlNames = controls.map((x) => x + "\0").join("")

	return new Writer()
		.u32(boneNames.length)
		.u32(controlNames.length)
		.u64(matrices.bytes.length)
		.u32(pairs.length * 4)
		.u32(triples.length * 6)
		.str(boneNames)
		.str(controlNames)
		.append(matrices)
		.append(new Writer().append(new Uint8Array(pairs.flat().flatMap((x) => [x & 255, x >> 8]))))
		.append(new Writer().append(new Uint8Array(triples.flat().flatMap((x) => [x & 255, x >> 8]))))
		.toArray()
}

const SPEC: FacsSpec = {
	bones: ["Jaw", "Lip"],
	controls: ["c_JD", "c_PK", "x_Unknown"],
	pairs: [[0, 1]],
	triples: [[0, 1, 2]],
	// Columns: JawDrop, Pucker, x_Unknown, JawDrop+Pucker, JawDrop+Pucker+x_Unknown.
	values: {
		px: [0, 0.5, 0, 0, 0, 0, 0, 0, 0, 0],
		py: [0, 0, 0, 0, 0, 0, 0, 0, 4, 0],
		rx: [90, 0, 0, 0, 0, 0, 0, 0, 0, 0],
	},
}

test("FACS data reads its names, both matrix encodings and the correctives", () => {
	for (const version of [1, 2] as const) {
		const facs = parseFacs(facsBlob({ ...SPEC, version }))

		assert.deepEqual(facs.boneNames, ["Jaw", "Lip"])
		assert.deepEqual(facs.controlNames, ["c_JD", "c_PK", "x_Unknown"])
		assert.deepEqual(facs.correctives, [
			[0, 1],
			[0, 1, 2],
		])
		assert.equal(facs.cols, 5)

		const near = (axis: FacsAxis, at: number, expected: number) =>
			assert.ok(
				Math.abs((facs.transforms[axis][at] ?? NaN) - expected) < 1e-3,
				`${axis}[${at}] v${version}`,
			)

		near("rx", 0, 90)
		near("px", 1, 0.5)
		near("py", 8, 4)
		near("pz", 3, 0)
	}
})

test("FACS data with a wrong size is refused", () => {
	const blob = facsBlob(SPEC)
	assert.throws(() => parseFacs(blob.subarray(0, blob.length - 1)))
	assert.throws(() => parseFacs(new Writer().append(blob).u8(0).toArray()))
})

const v5Mesh = (facs: Uint8Array, format: number) =>
	new Writer()
		.str("version 5.00\n")
		.u16(32)
		.u16(0)
		.u32(0) // vertices
		.u32(0) // faces
		.u16(0) // lods
		.u16(0) // bones
		.u32(0) // name table
		.u16(0) // subsets
		.u8(0)
		.u8(0)
		.u32(format)
		.u32(facs.length)
		.append(facs)
		.toArray()

const v6Mesh = (facs: Uint8Array) =>
	new Writer()
		.str("version 6.00\n")
		.str("FACS\0\0\0\0")
		.u32(1)
		.u32(facs.length + 4)
		.u32(facs.length)
		.append(facs)
		.toArray()

test("Meshes carry their FACS data: v5 at the end, v6 and up in a chunk", () => {
	const blob = facsBlob(SPEC)

	assert.deepEqual(RBXMeshParser.parse(v5Mesh(blob, 1)).facs?.boneNames, ["Jaw", "Lip"])
	assert.equal(RBXMeshParser.parse(v5Mesh(blob, 0)).facs, undefined)
	assert.deepEqual(RBXMeshParser.parse(v6Mesh(blob)).facs?.controlNames, ["c_JD", "c_PK", "x_Unknown"])
})

test("A mesh with broken FACS data still loads, without a face rig", () => {
	const blob = facsBlob(SPEC)
	const warn = console.warn
	console.warn = () => {}

	try {
		const mesh = RBXMeshParser.parse(v5Mesh(blob.subarray(0, 30), 1))
		assert.equal(mesh.facs, undefined)
	} finally {
		console.warn = warn
	}
})

// Row major rotation, as the mesh stores bone cframes.
type Rotation = readonly [number, number, number, number, number, number, number, number, number]

const ROT_Y_90: Rotation = [0, 0, 1, 0, 1, 0, -1, 0, 0]
const IDENTITY: Rotation = [1, 0, 0, 0, 1, 0, 0, 0, 1]

const rigMesh = (jawRotation = IDENTITY): Mesh => {
	const head: MeshBone = { name: "Head", cframe: [0, 0, 0, ...IDENTITY] }
	const jaw: MeshBone = { name: "Jaw", parent: head, cframe: [0, -1, 0, ...jawRotation] }
	const lip: MeshBone = { name: "Lip", parent: jaw, cframe: [0, -1, 1, ...IDENTITY] }

	return {
		vertices: new Float32Array(),
		normals: new Float32Array(),
		uvs: new Float32Array(),
		faces: new Uint32Array(),
		lods: [0, 0],
		bones: [head, jaw, lip],
		facs: parseFacs(facsBlob(SPEC)),
	}
}

const skinOf = (mesh: Mesh): FaceSkinBone[] =>
	(mesh.bones ?? []).map((bone) => ({
		name: bone.name,
		matrixWorld: new THREE.Matrix4().makeScale(2, 2, 2),
		inverse: new THREE.Matrix4().makeScale(3, 3, 3),
	}))

const posed = (bone: FaceSkinBone | undefined, x: number, y: number, z: number) =>
	new THREE.Vector3(x, y, z).applyMatrix4(
		new THREE.Matrix4().multiplyMatrices(
			bone?.matrixWorld ?? new THREE.Matrix4(),
			bone?.inverse ?? new THREE.Matrix4(),
		),
	)

const assertNear = (actual: THREE.Vector3, expected: [number, number, number], message: string) =>
	assert.ok(
		actual.distanceTo(new THREE.Vector3(...expected)) < 1e-3,
		`${message}: ${actual.toArray().join(",")}`,
	)

const controls =
	(values: Record<string, number>) =>
	(name: string): number =>
		values[name] ?? 0

test("All controls at 0 leave the skinned bones as the avatar set them", () => {
	const mesh = rigMesh()
	const rig = new FaceRig(must(mesh.facs), mesh)
	const skin = skinOf(mesh)

	rig.pose(controls({}), skin, () => false)

	for (const bone of skin) {
		assert.deepEqual(bone.matrixWorld.elements, new THREE.Matrix4().makeScale(2, 2, 2).elements)
		assert.deepEqual(bone.inverse.elements, new THREE.Matrix4().makeScale(3, 3, 3).elements)
	}
})

test("A control rotates its bone in degrees, and children follow", () => {
	const mesh = rigMesh()
	const rig = new FaceRig(must(mesh.facs), mesh)
	const skin = skinOf(mesh)

	rig.pose(controls({ JawDrop: 1 }), skin, () => false)

	// The lip sits 1 in front of the jaw. Turning 90 degrees about X puts it 1 below.
	assertNear(posed(skin[2], 0, -1, 1), [0, -2, 0], "lip")
	assertNear(posed(skin[1], 0, -1, 0), [0, -1, 0], "jaw pivot")
	assert.deepEqual(skin[0]?.matrixWorld.elements, new THREE.Matrix4().makeScale(2, 2, 2).elements)
})

test("Offsets are in the bone's own frame, and correctives weigh the product of their controls", () => {
	const mesh = rigMesh(ROT_Y_90)
	const rig = new FaceRig(must(mesh.facs), mesh)
	const skin = skinOf(mesh)

	// Pucker alone moves the jaw 0.5 along its own X, which the bind turns to world -Z.
	rig.pose(controls({ Pucker: 1 }), skin, () => false)
	assertNear(posed(skin[1], 0, -1, 0), [0, -1, -0.5], "jaw")

	// Both at 0.5: the pair's corrective weighs 0.25, so the lip goes 1 up its own frame on top of the jaw's pose.
	rig.pose(controls({ JawDrop: 0.5, Pucker: 0.5 }), skin, () => false)
	const expected = posed(skin[1], 0, 0, 1)
	assertNear(posed(skin[2], 0, -1, 1), [expected.x, expected.y, expected.z], "lip corrective")

	rig.pose(controls({ JawDrop: 0.5 }), skin, () => false)
	assertNear(posed(skin[2], 0, -1, 1), posed(skin[1], 0, -1, 1).toArray(), "lip without corrective")
})

test("Values outside 0 to 1 are clamped, and rig joints are never overwritten", () => {
	const mesh = rigMesh()
	const rig = new FaceRig(must(mesh.facs), mesh)
	const skin = skinOf(mesh)

	rig.pose(controls({ JawDrop: 5 }), skin, (name) => name === "Jaw")
	assert.deepEqual(skin[1]?.matrixWorld.elements, new THREE.Matrix4().makeScale(2, 2, 2).elements)
	assertNear(posed(skin[2], 0, -1, 1), [0, -2, 0], "lip")
})

const inst = (
	className: string,
	name: string,
	props: Record<string, [unknown, string]> = {},
	children: RBXInstance[] = [],
) => {
	const result = new RBXInstance(className)
	result.setProperty("Name", name, "string")

	for (const [key, [value, type]] of Object.entries(props)) {
		result.setProperty(key, value as string, type as "string")
	}

	for (const child of children) {
		child.Parent = result
		result.Children.push(child)
	}

	return result
}

const IDENTITY_CFRAME: [unknown, string] = [[0, 0, 0, ...IDENTITY], "CFrame"]

const keyframe = (time: number, values: Record<string, number>) =>
	inst("Keyframe", "Keyframe", { Time: [time, "float"] }, [
		inst("Pose", "HumanoidRootPart", { Weight: [0, "float"], CFrame: IDENTITY_CFRAME }, [
			inst("Pose", "Head", { Weight: [0, "float"], CFrame: IDENTITY_CFRAME }, [
				inst(
					"Folder",
					"FaceControls",
					{},
					Object.entries(values).map(([name, value]) =>
						inst("NumberPose", name, { Value: [value, "double"], Weight: [1, "float"] }),
					),
				),
			]),
		]),
	])

test("A KeyframeSequence's NumberPoses become FaceControls tracks, and move no joints", () => {
	const sequence = inst("KeyframeSequence", "Mood", { Priority: [1000, "int"] }, [
		keyframe(1, { JawDrop: 0.5 }),
		keyframe(0, { JawDrop: 0, Pucker: 1 }),
	])
	const clip = RBXAnimationParser.parse(sequence)

	assert.deepEqual(clip.keyframes, {})
	assert.deepEqual(
		clip.faceControls?.["JawDrop"]?.map((x) => [x.time, x.value]),
		[
			[0, 0],
			[1, 0.5],
		],
	)
	assert.equal(RBXAnimator.sampleFace(must(clip.faceControls?.["JawDrop"]), 0.5, false), 0.25)
})

const valuesAndTimes = (keys: [time: number, value: number][]) => {
	const writer = new Writer().u32(2).u32(keys.length)
	for (const [, value] of keys) {
		writer.u8(1).u8(0).f32(value).f32(0).f32(0)
	}
	writer.u32(1).u32(keys.length)
	for (const [time] of keys) {
		writer.u32(time * 2400)
	}
	return String.fromCharCode(...writer.bytes)
}

test("A CurveAnimation's FaceControls FloatCurves become tracks and stretch the clip", () => {
	const curves = inst("CurveAnimation", "Emote", { Priority: [2, "int"] }, [
		inst("Folder", "HumanoidRootPart", {}, [
			inst("Folder", "Head", {}, [
				inst("Folder", "FaceControls", {}, [
					inst("FloatCurve", "LeftEyeClosed", {
						ValuesAndTimes: [
							valuesAndTimes([
								[0, 0],
								[2, 1],
							]),
							"string",
						],
					}),
				]),
			]),
		]),
	])
	const clip = RBXAnimationParser.parse(curves)

	assert.equal(clip.isCurveAnimation, true)
	assert.equal(clip.length, 2)
	assert.deepEqual(clip.keyframes, {})
	assert.equal(RBXAnimator.sampleFace(must(clip.faceControls?.["LeftEyeClosed"]), 1, true), 0.5)
})

test("Higher priorities fill a control first; the mood fills what animations leave", () => {
	const animator = new RBXAnimator()
	const pose = (value: number) => [{ time: 0, value, easingdir: undefined, easingstyle: undefined }]

	animator.play({
		length: 1,
		priority: 1,
		keyframes: {},
		faceControls: { JawDrop: pose(0.2), Pucker: pose(0.5) },
	})
	animator.play({ length: 1, priority: 3, keyframes: {}, faceControls: { JawDrop: pose(1) } })
	animator.update()

	assert.equal(animator.faceValues.get("JawDrop"), 1)
	assert.equal(animator.faceValues.get("Pucker"), 0.5)

	const face = new AvatarFace()
	face.mood = { length: 0, keyframes: {}, faceControls: { Pucker: pose(1), LeftEyeClosed: pose(0.75) } }
	face.update(animator)

	assert.equal(face.read("JawDrop"), 1)
	assert.equal(face.read("Pucker"), 0.5)
	assert.equal(face.read("LeftEyeClosed"), 0.75)
	assert.equal(face.read("Corrugator"), 0)
})

const followTarget = (positions: number[], matrix = new THREE.Matrix4()) => {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(positions), 3))
	return { matrix, geometry }
}

test("A layered accessory's bones named like the head's take its face pose, in the accessory's own space", () => {
	const head = rigMesh()
	const rig = new FaceRig(must(head.facs), head)
	const accessory: Mesh = {
		...rigMesh(),
		bones: [
			{ name: "Head", cframe: [0, 0, 0, ...IDENTITY] },
			{ name: "Jaw", cframe: [0, 0, 0, ...IDENTITY] },
		],
	}
	const skin = skinOf(accessory)
	const follower = new FaceFollower(head, accessory, rig, false)
	// The accessory sits 1 in front of the head, so its (0, -1, 0) is the head's (0, -1, 1).
	const accessoryTarget = followTarget([], new THREE.Matrix4().makeTranslation(0, 0, 1))

	rig.pose(controls({ JawDrop: 1 }), skinOf(head), () => false)
	follower.pose(skin, followTarget([]), accessoryTarget, (name) => name === "Head")

	assertNear(posed(skin[1], 0, -1, 0), [0, -2, -1], "jaw")
	assert.deepEqual(skin[0]?.matrixWorld.elements, new THREE.Matrix4().makeScale(2, 2, 2).elements)
})

test("A bone the head lacks takes the pose of the head under its vertices, and is left alone at rest", () => {
	const head: Mesh = {
		...rigMesh(),
		// One vertex on the jaw where the brow sits, one far away on the head.
		skinIndices: Uint16Array.from([1, 0, 0, 0, 0, 0, 0, 0]),
		skinWeights: Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0]),
	}
	const rig = new FaceRig(must(head.facs), head)
	const accessory: Mesh = {
		...rigMesh(),
		bones: [
			{ name: "Brow", cframe: [0, 0, 0, ...IDENTITY] },
			{ name: "Tip", cframe: [0, 0, 0, ...IDENTITY] },
		],
	}
	const headTarget = followTarget([0, -1, 1, 0, 5, 0])
	// Its first vertex, on the brow, sits on the head's jaw vertex. The second, on the tip, sits far from the head.
	const accessoryTarget = followTarget([0, -1, 0, 0, 3, 0], new THREE.Matrix4().makeTranslation(0, 0, 1))
	accessoryTarget.geometry.setAttribute(
		"skinIndex",
		new THREE.BufferAttribute(Uint16Array.from([0, 0, 0, 0, 1, 0, 0, 0]), 4),
	)
	accessoryTarget.geometry.setAttribute(
		"skinWeight",
		new THREE.BufferAttribute(Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0]), 4),
	)
	const follower = new FaceFollower(head, accessory, rig, true)
	const skin = skinOf(accessory)

	rig.pose(controls({ JawDrop: 1 }), skinOf(head), () => false)
	follower.pose(skin, headTarget, accessoryTarget, () => false)

	// The head's (0, -1, 1) turns to (0, -2, 0). Nothing moves under the tip.
	assertNear(posed(skin[0], 0, -1, 0), [0, -2, -1], "brow")
	assert.deepEqual(skin[1]?.matrixWorld.elements, new THREE.Matrix4().makeScale(2, 2, 2).elements)

	const still = skinOf(accessory)
	rig.pose(controls({}), skinOf(head), () => false)
	follower.pose(still, headTarget, accessoryTarget, () => false)
	assert.deepEqual(still[0]?.matrixWorld.elements, new THREE.Matrix4().makeScale(2, 2, 2).elements)
})

test("An AutoSkin brow takes the face bones under each vertex, and stays rigid while the face rests", () => {
	const head: Mesh = {
		...rigMesh(),
		skinIndices: Uint16Array.from([1, 0, 0, 0, 0, 0, 0, 0]),
		skinWeights: Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0]),
	}
	const rig = new FaceRig(must(head.facs), head)
	const headTarget = followTarget([0, -1, 1, 0, 5, 0])
	// Its first vertex sits on the head's jaw vertex, the second far from the head.
	const accessoryTarget = followTarget([0, -1, 0, 0, 3, 0], new THREE.Matrix4().makeTranslation(0, 0, 1))
	const autoSkin = new FaceAutoSkin(head, rig, false)

	rig.pose(controls({}), skinOf(head), () => false)
	assert.equal(autoSkin.pose(headTarget, accessoryTarget), false)

	rig.pose(controls({ JawDrop: 1 }), skinOf(head), () => false)
	assert.equal(autoSkin.pose(headTarget, accessoryTarget), true)

	const indices = Array.from(accessoryTarget.geometry.getAttribute("skinIndex").array)
	const weights = Array.from(accessoryTarget.geometry.getAttribute("skinWeight").array)
	assert.deepEqual(weights, [0, 1, 0, 0, 1, 0, 0, 0])

	const jaw = autoSkin.bones[indices[1] ?? 0]
	assert.equal(autoSkin.proxies[indices[1] ?? 0], 1)
	assertNear(posed(jaw, 0, -1, 0), [0, -2, -1], "jaw vertex")
	assert.deepEqual(autoSkin.bones[0]?.matrixWorld.elements, new THREE.Matrix4().elements)
})

test("A lash strand takes the skin of its root, the vertices of its piece nearest the head", () => {
	// Strand A is 0 to 2 and strand B is 3 to 5. Vertex 6 sits where 2 does, split off for its uvs.
	const positions = [0, 0, 0, 0, 1, 0, 0, 2, 0, 5, 0, 0, 5, 1, 0, 5, 2, 0, 0, 2, 0]
	const faces = [0, 1, 2, 3, 4, 5]
	const distances = [0.001, 0.05, 0.1, 0.003, 0.002, NaN, NaN]

	assert.deepEqual(Array.from(rootsOf(positions, faces, distances)), [0, 0, 0, 3, 4, 4, 0])
})

test("A strand lying up the lid keeps its lid root; a piece along the lid keeps its roots", () => {
	// Strand A runs up from the lid, 0 to 4, its tip touching the skin. Piece B runs along the lid, 5 to 9.
	const positions = [0, 0, 0, 0.1, 0.5, 0, 0, 1, 0, 0.1, 1.5, 0, 0, 2, 0]
	positions.push(5, 0, 0, 5.5, 0, 0, 6, 0, 0, 6.5, 0, 0, 7, 0, 0)
	const faces = [0, 1, 2, 2, 3, 4, 5, 6, 7, 7, 8, 9]
	const distances = [0.001, 0.05, 0.05, 0.05, 0.0005, 0.001, 0.05, 0.05, 0.05, 0.002]
	// The lid moves down as the eyes close. The skin under A's tip and B's far end stays.
	const lift = [0, -1, 0, 0, -0.5, 0, 0, -0.5, 0, 0, -0.5, 0, 0, 0, 0]
	lift.push(...lift)

	assert.deepEqual(Array.from(rootsOf(positions, faces, distances)), [0, 0, 0, 4, 4, 5, 5, 5, 9, 9])
	assert.deepEqual(Array.from(rootsOf(positions, faces, distances, lift)), [0, 0, 0, 0, 0, 5, 5, 5, 9, 9])
})

test("Surface weights fade smoothly from a moving head vertex to a still one", () => {
	const head = {
		// A moving vertex on bone 1 and a still one on bone 0, 0.1 apart.
		positions: [-0.05, 0, 0, 0.05, 0, 0],
		skinIndices: [1, 0, 0, 0, 0, 0, 0, 0],
		skinWeights: [1, 0, 0, 0, 1, 0, 0, 0],
		movable: [false, true],
	}
	const steps = 41
	const positions = Array.from({ length: steps }, (_, i) => [
		-0.1 + (0.2 * i) / (steps - 1),
		0.01,
		0,
	]).flat()
	const share = new Array<number>(steps).fill(1)
	share[0] = 0.5
	const binding = bindToSurface(positions, share, new THREE.Matrix4(), head)

	const weightOf = (vertex: number) => {
		const j = binding.vertices.indexOf(vertex)
		return j !== -1 && binding.bones[j * 4] === 1 ? (binding.weights[j * 4] ?? 0) : 0
	}
	assert.ok(binding.vertices.length < steps, "vertices with nothing moving under them are left out")
	assert.ok(Math.abs(weightOf(0) - 0.5) < 1e-6, "share scales the weight")
	assert.ok(Math.abs(weightOf(10) - 1) < 1e-6, "on the moving vertex")
	assert.equal(weightOf(steps - 1), 0, "past the still vertex")

	for (let j = 2; j < steps; j++) {
		assert.ok(weightOf(j) <= weightOf(j - 1) + 1e-6, `fades monotonically at ${j}`)
		assert.ok(weightOf(j - 1) - weightOf(j) < 0.2, `no jump at ${j}`)
	}

	const far = bindToSurface([0, 1, 0], [1], new THREE.Matrix4(), head)
	assert.equal(far.vertices.length, 0, "nothing near")
})

function must<T>(value: T | null | undefined): T {
	assert.ok(value !== null && value !== undefined)
	return value
}
