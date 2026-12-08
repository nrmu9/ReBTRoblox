import { test } from "node:test"
import assert from "node:assert/strict"
import {
	clientCopy,
	clientPath,
	entryData,
	findDirectory,
	isStaleKey,
	loadClientFile,
	loadStudioFile,
	parseDirectory,
	parseManifest,
	unpack,
} from "@/engine/ClientContent"

// Zips built here, as Roblox's packages are laid out: backslashes, folder entries, Deflate and stored files.

interface Fixture {
	name: string
	data: Uint8Array
	deflate: boolean
	/** A local extra field longer than the central one, as some zip tools write. */
	localExtra?: number
}

const text = (value: string) => new TextEncoder().encode(value)

const bytesOf = (file: ArrayBuffer | null) => new Uint8Array(file ?? new ArrayBuffer(0))

const concat = (parts: Uint8Array[]) => {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
	let at = 0

	for (const part of parts) {
		out.set(part, at)
		at += part.length
	}

	return out
}

const deflate = async (data: Uint8Array) =>
	new Uint8Array(
		await new Response(
			new Blob([data as Uint8Array<ArrayBuffer>])
				.stream()
				.pipeThrough(new CompressionStream("deflate-raw")),
		).arrayBuffer(),
	)

/** A record of little endian numbers, each [offset, value, bytes]. */
const record = (length: number, fields: Array<[number, number, 2 | 4]>) => {
	const bytes = new Uint8Array(length)
	const view = new DataView(bytes.buffer)

	for (const [at, value, size] of fields) {
		if (size === 2) {
			view.setUint16(at, value, true)
		} else {
			view.setUint32(at, value, true)
		}
	}

	return bytes
}

const makeZip = async (files: Fixture[]) => {
	const locals: Uint8Array[] = []
	const centrals: Uint8Array[] = []
	let offset = 0

	for (const file of files) {
		const name = text(file.name)
		const packed = file.deflate ? await deflate(file.data) : file.data
		const extra = new Uint8Array(file.localExtra ?? 0)
		const method = file.deflate ? 8 : 0

		locals.push(
			record(30, [
				[0, 0x04034b50, 4],
				[8, method, 2],
				[18, packed.length, 4],
				[22, file.data.length, 4],
				[26, name.length, 2],
				[28, extra.length, 2],
			]),
			name,
			extra,
			packed,
		)

		centrals.push(
			record(46, [
				[0, 0x02014b50, 4],
				[10, method, 2],
				[20, packed.length, 4],
				[24, file.data.length, 4],
				[28, name.length, 2],
				[42, offset, 4],
			]),
			name,
		)

		offset += 30 + name.length + extra.length + packed.length
	}

	const directory = concat(centrals)
	const end = record(22, [
		[0, 0x06054b50, 4],
		[8, files.length, 2],
		[10, files.length, 2],
		[12, directory.length, 4],
		[16, offset, 4],
	])

	return concat([...locals, directory, end])
}

const smoke = text("smoke texture ".repeat(40))
const fire = text("fire texture")
const head = text("version 1.00\nhead mesh ".repeat(20))

let zips: Promise<{ textures: Uint8Array; avatar: Uint8Array }> | null = null

const fixtures = () =>
	(zips ??= (async () => ({
		textures: await makeZip([
			{ name: "\\", data: new Uint8Array(0), deflate: false },
			{ name: "\\particles\\", data: new Uint8Array(0), deflate: false },
			{ name: "particles\\smoke_main.dds", data: smoke, deflate: true },
			{ name: "particles\\Fire_Main.dds", data: fire, deflate: false, localExtra: 300 },
		]),
		avatar: await makeZip([{ name: "heads\\headA.mesh", data: head, deflate: true }]),
	}))())

test("rbxasset:// urls map to a top folder and a lowercase path", () => {
	assert.deepEqual(clientPath("rbxasset://textures/particles/Fire_Main.dds"), [
		"textures",
		"particles/fire_main.dds",
	])
	assert.deepEqual(clientPath(" rbxasset://textures\\particles\\smoke_main.dds"), [
		"textures",
		"particles/smoke_main.dds",
	])
	assert.deepEqual(clientPath("RBXASSET://avatar//heads/headA.mesh"), ["avatar", "heads/heada.mesh"])
	assert.equal(clientPath("rbxasset://textures/../avatar/heads/head.mesh"), null)
	assert.equal(clientPath("rbxasset://shaders/x.bin"), null)
	assert.equal(clientPath("rbxasset://textures"), null)
	assert.equal(clientPath("rbxassetid://123"), null)
	assert.equal(clientCopy("rbxasset://textures/particles/fire_main.dds"), "rbxassetid://17714517825")
	assert.equal(clientCopy("rbxasset://avatar/heads/headA.mesh"), "rbxassetid://2957717479")
	assert.equal(clientCopy("rbxasset://textures/particles/fire_sparks_main.dds"), null)
})

test("the manifest lists each package's md5 and packed size", () => {
	const manifest = [
		"v0",
		"RobloxApp.zip",
		"044ef1d9fbf27f83f715f9e5cca0d21e",
		"140054008",
		"177362475",
		"content-textures2.zip",
		"13BD4D729BED81AAED788E7904476FBE",
		"5747337",
		"5994283",
		"broken.zip",
		"not an md5",
		"1",
		"1",
		"",
	].join("\r\n")

	assert.deepEqual(parseManifest(manifest), {
		"RobloxApp.zip": { md5: "044ef1d9fbf27f83f715f9e5cca0d21e", size: 140054008 },
		"content-textures2.zip": { md5: "13bd4d729bed81aaed788e7904476fbe", size: 5747337 },
	})
})

test("the central directory is found from the zip's end and lists files, not folders", async () => {
	const { textures } = await fixtures()
	const place = findDirectory(textures.subarray(textures.length - 64))
	assert.ok(place)

	const entries = parseDirectory(textures.subarray(place.offset, place.offset + place.length))
	assert.deepEqual(Object.keys(entries), ["particles/smoke_main.dds", "particles/fire_main.dds"])
	assert.equal(entries["particles/fire_main.dds"]?.method, 0)
	assert.equal(entries["particles/smoke_main.dds"]?.method, 8)
	assert.equal(entries["particles/smoke_main.dds"]?.size, smoke.length)
	assert.equal(findDirectory(text("no zip here at all, just some text")), null)
})

test("an entry's bytes come from its local header, inflated or stored", async () => {
	const { textures } = await fixtures()
	const place = findDirectory(textures)
	assert.ok(place)
	const entries = parseDirectory(textures.subarray(place.offset, place.offset + place.length))

	for (const [path, expected] of [
		["particles/smoke_main.dds", smoke],
		["particles/fire_main.dds", fire],
	] as const) {
		const entry = entries[path]
		assert.ok(entry)
		const data = entryData(textures.subarray(entry.offset), entry)
		assert.ok(data)
		assert.deepEqual(bytesOf(await unpack(data, entry)), expected)
	}

	const entry = entries["particles/fire_main.dds"]
	assert.ok(entry)
	// Cut before the end of its data, as a read that guessed the extra field too short.
	assert.equal(entryData(textures.subarray(entry.offset, entry.offset + entry.head + 10), entry), null)
	assert.equal(await unpack(text("abc"), { ...entry, method: 14 }), null)
	assert.equal(await unpack(text("abc"), { ...entry, size: 4 }), null)
})

test("files load from the current client's packages a range at a time", async () => {
	const { textures, avatar } = await fixtures()
	const requests: string[] = []
	const packages: Record<string, Uint8Array> = {
		"content-textures2.zip": textures,
		"content-avatar.zip": avatar,
	}
	const manifest = ["v0"]

	for (const [name, zip] of Object.entries(packages)) {
		manifest.push(name, name.length.toString(16).padStart(32, "0"), String(zip.length), "0")
	}

	globalThis.fetch = (async (url: string, init?: RequestInit) => {
		const range = new Headers(init?.headers).get("Range")
		requests.push(range ? `${url} ${range}` : url)

		if (url.endsWith("/client-version/WindowsPlayer")) {
			return Response.json({ clientVersionUpload: "version-abc123" })
		}

		if (url === "https://setup.rbxcdn.com/version-abc123-rbxPkgManifest.txt") {
			return new Response(manifest.join("\n"))
		}

		const zip = packages[url.replace("https://setup.rbxcdn.com/version-abc123-", "")]
		const [, start, end] = range?.match(/^bytes=(\d+)-(\d+)$/) ?? []

		if (!zip || start === undefined || end === undefined) {
			return new Response(null, { status: 404 })
		}

		return new Response(zip.slice(+start, +end + 1), { status: 206 })
	}) as typeof fetch

	assert.deepEqual(bytesOf(await loadClientFile("rbxasset://textures/particles/smoke_main.dds")), smoke)

	// Every request is a range, and none reads a whole package.
	const ranges = requests.filter((request) => request.includes(".zip"))
	assert.ok(ranges.every((request) => / bytes=\d+-\d+$/.test(request)))
	assert.equal(ranges.length, 3)

	requests.length = 0
	assert.deepEqual(bytesOf(await loadClientFile("rbxasset://textures/particles/FIRE_MAIN.dds")), fire)
	assert.deepEqual(bytesOf(await loadClientFile("rbxasset://avatar/heads/headA.mesh")), head)
	assert.equal(await loadClientFile("rbxasset://textures/particles/missing.dds"), null)
	assert.equal(await loadClientFile("rbxasset://sounds/missing.ogg"), null)

	// The version, manifest and directory were read once. The fire's longer local header took a second read.
	assert.ok(!requests.some((request) => request.includes("client-version") || request.includes("Manifest")))
	assert.equal(requests.filter((request) => request.includes("textures2")).length, 2)
	assert.equal(requests.filter((request) => request.includes("avatar")).length, 3)
})

test("Studio files come from Studio's own version and packages", async () => {
	const icon = text("studio part icon")
	const svg = await makeZip([
		{ name: "Shared\\InsertableObjects\\Light\\Standard\\Part@2x.png", data: icon, deflate: true },
	])
	const name = "content-studio_svg_textures.zip"
	const requests: string[] = []

	globalThis.fetch = (async (url: string, init?: RequestInit) => {
		const range = new Headers(init?.headers).get("Range")
		requests.push(url)

		if (url.endsWith("/client-version/WindowsStudio64")) {
			return Response.json({ clientVersionUpload: "version-def456" })
		}

		if (url === "https://setup.rbxcdn.com/version-def456-rbxPkgManifest.txt") {
			return new Response(["v0", name, "f".repeat(32), String(svg.length), "0"].join("\n"))
		}

		const [, start, end] = range?.match(/^bytes=(\d+)-(\d+)$/) ?? []

		if (
			url !== `https://setup.rbxcdn.com/version-def456-${name}` ||
			start === undefined ||
			end === undefined
		) {
			return new Response(null, { status: 404 })
		}

		return new Response(svg.slice(+start, +end + 1), { status: 206 })
	}) as typeof fetch

	assert.deepEqual(
		bytesOf(await loadStudioFile(name, "shared/insertableobjects/light/standard/part@2x.png")),
		icon,
	)
	assert.equal(await loadStudioFile(name, "shared/insertableobjects/light/standard/nothing@2x.png"), null)
	assert.equal(await loadStudioFile("content-other.zip", "x.png"), null)
	assert.ok(requests.every((url) => !url.includes("WindowsPlayer") && !url.includes("version-abc123")))

	// The player's files are still read from the player's version.
	assert.deepEqual(bytesOf(await loadClientFile("rbxasset://avatar/heads/headA.mesh")), head)
})

test("clearing one client's old packages leaves the other's files alone", () => {
	const old = "1".repeat(32)
	const kept = "2".repeat(32)
	const current = new Set([kept])

	assert.equal(isStaleKey("player", `dir:${old}`, current), true)
	assert.equal(isStaleKey("player", `file:${old}/particles/fire.dds`, current), true)
	assert.equal(isStaleKey("player", `file:${kept}/particles/fire.dds`, current), false)
	assert.equal(isStaleKey("player", `studio-dir:${old}`, current), false)
	assert.equal(isStaleKey("player", `studio-file:${old}/part.png`, current), false)
	assert.equal(isStaleKey("player", "state", current), false)

	assert.equal(isStaleKey("studio", `studio-file:${old}/part.png`, current), true)
	assert.equal(isStaleKey("studio", `studio-dir:${kept}`, current), false)
	assert.equal(isStaleKey("studio", `dir:${old}`, current), false)
	assert.equal(isStaleKey("studio", "studio-state", current), false)
})
