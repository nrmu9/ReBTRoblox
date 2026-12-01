import { test } from "node:test"
import assert from "node:assert/strict"
import * as THREE from "three"
import {
	collectEffects,
	evaluate,
	flipbookFrame,
	looseEffects,
	particleBudget,
	prop,
	shapePoint,
	squashed,
	type EmitterSource,
} from "@/engine/Avatar/Effects"

const close = (actual: number, expected: number, message?: string) =>
	assert.ok(Math.abs(actual - expected) < 1e-6, `${message ?? ""} ${actual} is not ${expected}`)

test("a sequence is interpolated between its points", () => {
	const sequence = [
		{ Time: 0, Value: 0 },
		{ Time: 0.5, Value: 10 },
		{ Time: 1, Value: 0 },
	]

	close(evaluate(sequence, 0, 0), 0)
	close(evaluate(sequence, 0.25, 0), 5)
	close(evaluate(sequence, 0.5, 0), 10)
	close(evaluate(sequence, 0.75, 0), 5)
	close(evaluate(sequence, 1, 0), 0)
})

test("an envelope widens a value by up to its size, either way", () => {
	const sequence = [
		{ Time: 0, Value: 2, Envelope: 1 },
		{ Time: 1, Value: 2, Envelope: 1 },
	]

	close(evaluate(sequence, 0.5, 1), 3)
	close(evaluate(sequence, 0.5, -1), 1)
	close(evaluate(sequence, 0.5, 0), 2)
})

test("squash narrows and lengthens, or widens and shortens, keeping the area", () => {
	assert.deepEqual(squashed(0), [1, 1])
	close(squashed(1)[0], 0.5, "width")
	close(squashed(1)[1], 2, "height")
	close(squashed(-1)[0], 2, "width")
	close(squashed(-1)[1], 0.5, "height")

	for (const amount of [-3, -0.5, 0.5, 3]) {
		const [width, height] = squashed(amount)
		close(width * height, 1, `area at ${amount}`)
	}
})

const source = (over: Partial<EmitterSource>) =>
	({
		direction: new THREE.Vector3(0, 1, 0),
		shape: 0,
		surface: false,
		inOut: 0,
		partial: 1,
		...over,
	}) as EmitterSource

const box: [number, number, number] = [4, 2, 6]

test("a sphere's surface points sit on the part's ellipsoid", () => {
	const point = new THREE.Vector3()
	const out = new THREE.Vector3()

	for (let i = 0; i < 200; i++) {
		shapePoint(source({ shape: 1, surface: true }), box, point, out)
		close((point.x / 2) ** 2 + (point.y / 1) ** 2 + (point.z / 3) ** 2, 1, "on the surface")
		close(out.length(), 1, "the way out is a direction")
	}
})

test("a sphere's cap keeps to the emission side", () => {
	const point = new THREE.Vector3()
	const out = new THREE.Vector3()

	for (let i = 0; i < 200; i++) {
		shapePoint(source({ shape: 1, surface: true, partial: 0.5 }), box, point, out)
		assert.ok(out.y >= -1e-9, "half a sphere, on the emission side")
	}
})

test("a disc with partial opens a hole in its middle", () => {
	const point = new THREE.Vector3()
	const out = new THREE.Vector3()

	for (let i = 0; i < 200; i++) {
		shapePoint(source({ shape: 3, partial: 0.5 }), box, point, out)
		const reach = Math.hypot(point.x / 2, point.z / 3)
		assert.ok(reach >= 0.5 - 1e-9 && reach <= 1 + 1e-9, `${reach} is outside the ring`)
		close(point.y, 0, "flat across the axis")
		assert.deepEqual(out.toArray(), [0, 1, 0])
	}
})

test("a box's points stay inside the part", () => {
	const point = new THREE.Vector3()
	const out = new THREE.Vector3()

	for (let i = 0; i < 200; i++) {
		shapePoint(source({}), box, point, out)
		assert.ok(Math.abs(point.x) <= 2 && Math.abs(point.y) <= 1 && Math.abs(point.z) <= 3)
	}
})

test("flipbook modes pick their cells", () => {
	const loop = [0, 1, 2, 3, 4, 5].map((age) => flipbookFrame(0, 4, 0, age, 1, 0, 0))
	assert.deepEqual(loop, [0, 1, 2, 3, 0, 1])

	const pingPong = [0, 1, 2, 3, 4, 5, 6, 7].map((age) => flipbookFrame(2, 4, 0, age, 1, 0, 0))
	assert.deepEqual(pingPong, [0, 1, 2, 3, 2, 1, 0, 1])

	// OneShot spreads the whole book over the life, ignoring the framerate.
	const oneShot = [0, 0.24, 0.26, 0.5, 0.99, 1].map((t) => flipbookFrame(1, 4, 0, 100, 30, t, 0))
	assert.deepEqual(oneShot, [0, 0, 1, 2, 3, 3])

	for (let age = 0; age < 20; age += 0.37) {
		const cell = flipbookFrame(3, 16, 0, age, 4, 0, 0.42)
		const stepStart = Math.floor(age * 4) / 4 + 0.01
		assert.ok(Number.isInteger(cell) && cell >= 0 && cell < 16, `${cell} is not a cell`)
		assert.equal(cell, flipbookFrame(3, 16, 0, stepStart, 4, 0, 0.42), "steady within a step")
	}

	assert.equal(flipbookFrame(2, 1, 0, 3, 1, 0.5, 0), 0, "no book, no cells")
})

test("a busy emitter is thinned evenly instead of dropped", () => {
	const calm = particleBudget(20, 2, 8000)
	assert.equal(calm.rate, 20)
	assert.equal(calm.boost, 1)
	assert.ok(calm.capacity >= 20 * 2)

	const dense = particleBudget(1000, 5, 8000)
	assert.ok(dense.capacity <= 2000, "kept to the per emitter cap")
	assert.ok(dense.rate > 0 && dense.rate < 1000, "fewer spawns, still a stream")
	assert.ok(dense.rate * 5 <= dense.capacity, "never runs out of room, so it never stutters")
	close(dense.boost, 1000 / dense.rate)

	const crowded = particleBudget(100, 4, 0)
	assert.ok(crowded.capacity >= 64, "a late emitter still shows")
	assert.ok(crowded.rate > 0)
})

test("numbers are read under their file names too", () => {
	assert.equal(prop({ heat_xml: 8 }, ["Heat", "heat_xml"], 9), 8)
	assert.equal(prop({ Heat: 3, heat_xml: 8 }, ["Heat", "heat_xml"], 9), 3)
	assert.equal(prop({}, ["Heat", "heat_xml"], 9), 9)
	assert.equal(prop({ Heat: "x" }, ["Heat"], 9), 9)
})

test("Fire takes its size and heat from the names files use", () => {
	const fire = { ClassName: "Fire", size_xml: 3, heat_xml: 8, TimeScale: 0.5, Children: [] }
	const [effect] = collectEffects({ Size: [1, 1, 1], Children: [fire] }) as EmitterSource[]
	assert.ok(effect)

	close(effect.size[0]!.Value, 3 * 0.3, "starting size")
	close(effect.speed[1], 8 * 0.5, "upward speed from heat")
	close(effect.timeScale, 0.5)
})

test("emitter properties come through, flipbook mode included", () => {
	const emitter = {
		ClassName: "ParticleEmitter",
		Rate: 250000,
		FlipbookMode: 2,
		FlipbookLayout: 2,
		Lifetime: [1, 2],
		Children: [],
	}
	const [effect] = collectEffects({ Size: [1, 1, 1], Children: [emitter] }) as EmitterSource[]
	assert.ok(effect)

	assert.equal(effect.flipbookMode, 2)
	assert.equal(effect.grid, 4)
	assert.ok(effect.rate <= 5000, "a silly rate is kept sane")
})

test("particle effects under scripts move into the part they are in, as Roblox's thumbnailer moves them", () => {
	const emitter = { ClassName: "ParticleEmitter", Children: [] }
	const script = { ClassName: "Script", Children: [{ ClassName: "Folder", Children: [emitter] }] }
	const [effect] = collectEffects({ Size: [2, 3, 4], Children: [script] }) as EmitterSource[]
	assert.ok(effect)
	assert.deepEqual(effect.box, [2, 3, 4], "emitted from the part")

	const fire = { ClassName: "Fire", Children: [] }
	const light = { ClassName: "PointLight", Children: [] }
	const inPart = { ClassName: "Smoke", Children: [] }
	const tool = {
		ClassName: "Tool",
		Children: [
			{ ClassName: "Script", Children: [fire, light] },
			{
				ClassName: "Part",
				CFrame: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
				Size: [1, 1, 1],
				Children: [inPart],
			},
		],
	}
	assert.deepEqual(looseEffects(tool), [fire], "only particle effects outside any part")
	assert.equal(collectEffects({ Size: [1, 1, 1], Children: [] }, [fire]).length, 1)
})
