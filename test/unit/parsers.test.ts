import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { installXmlDom } from "./xmlDom"
import { RBXAnimationParser, RBXMeshParser, RBXModelParser } from "@/engine/Parser"
import { ByteReader } from "@/engine/Parser/ByteReader"
import type { Mesh } from "@/engine/Parser/MeshParser"
import type { RBXInstance } from "@/engine/Parser/ModelParser"

installXmlDom()

// Real files from Roblox's asset delivery, kept small.
const fixture = (name: string) => {
	const bytes = readFileSync(`test/unit/fixtures/engine/${name}`)
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

const child = (inst: RBXInstance | undefined, className: string) => {
	const found = inst?.Children.find((candidate) => candidate.ClassName === className)
	assert.ok(found, `no ${className}`)
	return found
}

const checkHat = (roots: RBXInstance[]) => {
	assert.equal(roots.length, 1)
	const accessory = roots[0]!
	assert.equal(accessory.ClassName, "Accessory")

	const handle = child(accessory, "Part")
	assert.equal(handle.Name, "Handle")
	assert.equal(handle["Parent"], accessory)

	const mesh = child(handle, "SpecialMesh")
	assert.match(String(mesh["MeshId"]), /\d+$/)
	assert.match(String(mesh["TextureId"]), /\d+$/)

	const attachment = child(handle, "Attachment")
	assert.equal(attachment.Name, "HatAttachment")
	return { accessory, handle, mesh }
}

test("an rbxmx hat reads with its mesh, texture and attachment", () => {
	const { accessory, handle, mesh } = checkHat(RBXModelParser.parse(fixture("hat-48474313.rbxmx")).result)

	assert.equal(accessory.Name, "Robloxclassicred")
	assert.equal(mesh["MeshId"], "http://www.roblox.com/asset/?id=46834172")
	assert.deepEqual((handle["CFrame"] as number[]).slice(0, 3), [0.5, 5.9000001, 0])
	assert.equal(handle["Anchored"], false)
})

test("a binary rbxm hat reads the same way, LZ4 chunks included", async () => {
	const parsed = RBXModelParser.parse(fixture("hat-4819740796.rbxm"))
	await parsed.promise
	const { mesh } = checkHat(parsed.result)
	assert.equal(mesh["MeshId"], "rbxassetid://4819720316")
})

test("a layered accessory keeps its wrap layer and surface appearance", async () => {
	const parsed = RBXModelParser.parse(fixture("layered-7178736794.rbxm"), { async: true })
	await parsed.promise

	const handle = child(parsed.result[0], "MeshPart")
	assert.match(String(handle["MeshId"]), /id=9073913457$/)
	assert.match(String(child(handle, "WrapLayer")["CageMeshId"]), /id=9073913497$/)

	const surface = child(handle, "SurfaceAppearance")
	assert.equal(surface["ColorMap"], "rbxassetid://7480346798")
	assert.equal(surface["NormalMap"], "rbxassetid://6689465121")
})

test("an rbxmx weld pair pointing at later parts gets both of its parts", () => {
	const ref = (name: string, target: string) => `<Ref name="${name}">${target}</Ref>`
	const item = (cls: string, id: string, props: string, inner = "") =>
		`<Item class="${cls}" referent="${id}"><Properties><string name="Name">${id}</string>${props}</Properties>${inner}</Item>`

	const xml = `<roblox version="4">${item(
		"Model",
		"M",
		"",
		item("Weld", "W1", ref("Part0", "A") + ref("Part1", "B")) +
			item("Weld", "W2", ref("Part0", "A") + ref("Part1", "B")) +
			item("Motor6D", "W3", ref("Part0", "B") + ref("Part1", "A")) +
			item("Part", "A", "") +
			item("Part", "B", ""),
	)}</roblox>`

	const model = RBXModelParser.parse(new TextEncoder().encode(xml)).result[0]!
	const byName = (name: string) => model.Children.find((inst) => inst.Name === name)!

	for (const weld of ["W1", "W2"]) {
		assert.equal(byName(weld)["Part0"], byName("A"), `${weld}.Part0`)
		assert.equal(byName(weld)["Part1"], byName("B"), `${weld}.Part1`)
	}
	assert.equal(byName("W3")["Part0"], byName("B"))
	assert.equal(byName("W3")["Part1"], byName("A"))
})

test("xml escapes and character references read back as text", () => {
	const xml = `<roblox version="4"><Item class="StringValue" referent="S"><Properties><string name="Name">a &amp; b &lt;c&gt; &#9;d</string><string name="Value"><![CDATA[x <y> & z]]></string></Properties></Item></roblox>`
	const value = RBXModelParser.parse(new TextEncoder().encode(xml)).result[0]!

	assert.equal(value.Name, "a & b <c> \td")
	assert.equal(value["Value"], "x <y> & z")
})

test("a keyframe animation reads every pose by joint, in time order", async () => {
	const parsed = RBXModelParser.parse(fixture("walk-913402848.rbxm"), { async: true })
	await parsed.promise

	const clip = RBXAnimationParser.parse(parsed.result[0])
	assert.ok(!clip.isCurveAnimation)
	assert.ok(clip.loop)
	assert.ok(clip.length > 0.5 && clip.length < 5, String(clip.length))

	const torso = clip.keyframes["LowerTorso.UpperTorso"] ?? []
	assert.ok(torso.length > 2)
	for (let i = 1; i < torso.length; i++) {
		assert.ok(torso[i]!.time >= torso[i - 1]!.time)
	}
	assert.ok(Object.keys(clip.keyframes).some((key) => key.endsWith(".Head")))
})

/** Faces point at real vertices, and every normal is a unit vector: a misread attribute shows up as off-length normals. */
const checkMesh = (mesh: Mesh) => {
	const vertexCount = mesh.vertices.length / 3
	assert.equal(mesh.normals.length, vertexCount * 3)
	assert.equal(mesh.uvs.length, vertexCount * 2)
	assert.equal(mesh.faces.length % 3, 0)

	for (const index of mesh.faces) {
		assert.ok(index < vertexCount)
	}

	let offLength = 0
	for (let i = 0; i < mesh.normals.length; i += 3) {
		const length = Math.hypot(mesh.normals[i]!, mesh.normals[i + 1]!, mesh.normals[i + 2]!)
		if (Math.abs(length - 1) > 0.02) {
			offLength++
		}
	}
	assert.equal(offLength, 0, `${offLength} of ${vertexCount} normals aren't unit length`)

	for (const value of mesh.vertices) {
		assert.ok(Number.isFinite(value))
	}
	assert.ok(mesh.lods.length >= 2 && mesh.lods[0] === 0)
}

test("a version 1 text mesh reads, and 1.00 is half size", () => {
	const face = "[2,0,0][0,0,1][0,0,0][0,2,0][0,0,1][1,0,0][0,0,2][0,0,1][0,1,0]"
	const half = RBXMeshParser.parse(new TextEncoder().encode(`version 1.00\r\n1\r\n${face}`))
	const full = RBXMeshParser.parse(new TextEncoder().encode(`version 1.01\n1\n${face}`))

	checkMesh(half)
	assert.deepEqual([...half.vertices], [1, 0, 0, 0, 1, 0, 0, 0, 1])
	assert.deepEqual([...full.vertices], [2, 0, 0, 0, 2, 0, 0, 0, 2])
	assert.deepEqual([...half.faces], [0, 1, 2])
})

test("binary meshes of each version read with unit normals", () => {
	for (const [name, vertices, faces] of [
		["mesh-v2-4819720316.mesh", 136, 76],
		["mesh-v4-105853739246597.mesh", 694, 1124],
		["mesh-v7-74460322782290.mesh", 858, 1488],
	] as const) {
		const mesh = RBXMeshParser.parse(fixture(name))
		checkMesh(mesh)
		assert.equal(mesh.vertices.length / 3, vertices, name)
		assert.equal(mesh.faces.length / 3, faces, name)
	}
})

test("an unknown mesh version is refused", () => {
	assert.throws(() => RBXMeshParser.parse(new TextEncoder().encode("version 9.00\n")))
})

const lz4 = (block: number[], size: number) => {
	const reader = new ByteReader(new Uint8Array(block))
	return [...reader.LZ4(block.length, size)]
}

test("LZ4 copies literals and matches, overlapping ones too", () => {
	const abc = [0x61, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68]
	assert.deepEqual(lz4([0x84, ...abc, 8, 0, 0x00], 16), [...abc, ...abc])
	assert.deepEqual(lz4([0x10, 0x61, 1, 0, 0x00], 5), [0x61, 0x61, 0x61, 0x61, 0x61])
})

test("LZ4 refuses a match offset of zero or before the start", () => {
	assert.throws(() => lz4([0x10, 0x61, 0, 0, 0x00], 5))
	assert.throws(() => lz4([0x10, 0x61, 2, 0, 0x00], 5))
})
