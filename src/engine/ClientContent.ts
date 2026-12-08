import { fetchFile } from "@/api/files"
import { field, isRecord } from "@/api/check"
import { must } from "@/util"
import { HOUR } from "@/util/time"
import { HttpStatus } from "@/api/http"
import { defineDb, openPageDb } from "@/platform/idb"
import type { Reader } from "@/platform/pageLocalValues"

// rbxasset:// files come from the packages Roblox's own installer downloads, read a range at a time.

/** The player's packages, and Studio's for what only Studio ships, each kept under its own keys. */
const CLIENTS = {
	player: {
		versionUrl: "https://clientsettingscdn.roblox.com/v2/client-version/WindowsPlayer",
		prefix: "",
	},
	studio: {
		versionUrl: "https://clientsettingscdn.roblox.com/v2/client-version/WindowsStudio64",
		prefix: "studio-",
	},
}

export type Client = keyof typeof CLIENTS
const SETUP_URL = "https://setup.rbxcdn.com/"
// How long a client version is used before asking for the current one again.
const VERSION_LIFE = 6 * HOUR
// Enough of a zip's end to hold its end of central directory record.
const TAIL = 1024
// A local header's extra field can differ from the central one. This covers the usual ones.
const LOCAL_SLACK = 256

/** The packages each top folder of rbxasset:// is unpacked from, searched in order. */
export const PACKAGES: Readonly<Record<string, readonly string[]>> = {
	avatar: ["content-avatar.zip"],
	configs: ["content-configs.zip"],
	fonts: ["content-fonts.zip", "content-platform-fonts.zip"],
	models: ["content-models.zip", "extracontent-models.zip"],
	sky: ["content-sky.zip"],
	sounds: ["content-sounds.zip"],
	terrain: ["content-terrain.zip"],
	textures: ["content-textures2.zip", "content-textures3.zip", "extracontent-textures.zip"],
}

/** Published copies of client files, used only when Roblox's client CDN can't be reached. */
const COPIES: Readonly<Record<string, number>> = {
	"textures/particles/fire_main.dds": 17714517825,
	"textures/particles/sparkles_main.dds": 9923098219,
	"textures/particles/smoke_main.dds": 5583162498,
	"textures/face.png": 2957705858,
	"avatar/meshes/leftarm.mesh": 2957740508,
	"avatar/meshes/leftleg.mesh": 2957740624,
	"avatar/meshes/rightarm.mesh": 2957740703,
	"avatar/meshes/rightleg.mesh": 2957740776,
	"avatar/meshes/torso.mesh": 2957740857,
	"avatar/heads/head.mesh": 2957715294,
	"avatar/heads/heada.mesh": 2957717479,
	"avatar/heads/headb.mesh": 2957719621,
	"avatar/heads/headc.mesh": 2957735435,
	"avatar/heads/headd.mesh": 2957735527,
	"avatar/heads/heade.mesh": 2957735616,
	"avatar/heads/headf.mesh": 2957735708,
	"avatar/heads/headg.mesh": 2957735779,
	"avatar/heads/headh.mesh": 2957735870,
	"avatar/heads/headi.mesh": 2957735956,
	"avatar/heads/headj.mesh": 2957736171,
	"avatar/heads/headk.mesh": 2957736290,
	"avatar/heads/headl.mesh": 2957736404,
	"avatar/heads/headm.mesh": 2957736496,
	"avatar/heads/headn.mesh": 2957736621,
	"avatar/heads/heado.mesh": 2957736751,
	"avatar/heads/headp.mesh": 2957736879,
	"avatar/compositing/compositpantstemplate.mesh": 2957742558,
	"avatar/compositing/compositshirttemplate.mesh": 2957742631,
	"avatar/compositing/composittshirt.mesh": 2957742706,
	"avatar/compositing/r15compositleftarmbase.mesh": 2957742791,
	"avatar/compositing/r15compositrightarmbase.mesh": 2957742881,
	"avatar/compositing/r15composittorsobase.mesh": 2957742957,
}

/** [top folder, rest of the path] of an rbxasset:// url, lowercase as content paths ignore case. */
export const clientPath = (url: string): [string, string] | null => {
	const match = /^rbxasset:\/\/(.+)$/i.exec(url.trim())
	// Old models may use backslashes.
	const path = match?.[1]?.replaceAll("\\", "/").replace(/\/+/g, "/").replace(/^\//, "").toLowerCase()
	const slash = path?.indexOf("/") ?? -1

	if (!path || slash < 1 || path.split("/").some((part) => part === "." || part === "..")) {
		return null
	}

	const root = path.slice(0, slash)
	return PACKAGES[root] ? [root, path.slice(slash + 1)] : null
}

export const clientCopy = (url: string) => {
	const path = clientPath(url)
	const id = path && COPIES[path.join("/")]
	return id ? `rbxassetid://${id}` : null
}

export interface PackageInfo {
	md5: string
	size: number
}

/** rbxPkgManifest.txt: a version line, then four lines a package: name, md5, packed size, unpacked size. */
export const parseManifest = (text: string): Record<string, PackageInfo> => {
	const lines = text.split(/\r?\n/).map((line) => line.trim())
	const packages: Record<string, PackageInfo> = {}

	for (let i = 1; i + 2 < lines.length; i += 4) {
		const name = lines[i] ?? ""
		const md5 = (lines[i + 1] ?? "").toLowerCase()
		const size = Number(lines[i + 2])

		if (
			/^[\w.-]+\.zip$/i.test(name) &&
			/^[0-9a-f]{32}$/.test(md5) &&
			Number.isSafeInteger(size) &&
			size > 0
		) {
			packages[name] = { md5, size }
		}
	}

	return packages
}

/** Where a file sits in its zip: its local header, packed and unpacked size, and Deflate (8) or stored (0). */
export interface ZipEntry {
	offset: number
	packed: number
	size: number
	method: number
	/** The local header as long as the central directory says, before its extra field. */
	head: number
}

const u16 = (bytes: Uint8Array, at: number) => (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8)
const u32 = (bytes: Uint8Array, at: number) => (u16(bytes, at) | (u16(bytes, at + 2) << 16)) >>> 0

/** The central directory's place and size, from the end of a zip whose last bytes are given. */
export const findDirectory = (tail: Uint8Array): { offset: number; length: number } | null => {
	for (let at = tail.length - 22; at >= 0; at--) {
		if (u32(tail, at) === 0x06054b50) {
			const length = u32(tail, at + 12)
			const offset = u32(tail, at + 16)
			// Zip64 marks these as all ones. Roblox's packages are far smaller.
			return offset === 0xffffffff || length === 0xffffffff ? null : { offset, length }
		}
	}

	return null
}

/** A central directory's files by lowercase path with forward slashes. Folders are left out. */
export const parseDirectory = (bytes: Uint8Array): Record<string, ZipEntry> => {
	const entries: Record<string, ZipEntry> = {}
	const decoder = new TextDecoder()

	for (let at = 0; at + 46 <= bytes.length && u32(bytes, at) === 0x02014b50;) {
		const nameLength = u16(bytes, at + 28)
		const extraLength = u16(bytes, at + 30)
		const commentLength = u16(bytes, at + 32)
		const name = decoder
			.decode(bytes.subarray(at + 46, at + 46 + nameLength))
			.replaceAll("\\", "/")
			.replace(/^\/+/, "")
			.toLowerCase()

		if (name && !name.endsWith("/")) {
			entries[name] = {
				offset: u32(bytes, at + 42),
				packed: u32(bytes, at + 20),
				size: u32(bytes, at + 24),
				method: u16(bytes, at + 10),
				head: 30 + nameLength,
			}
		}

		at += 46 + nameLength + extraLength + commentLength
	}

	return entries
}

/** A file's packed bytes, from bytes read at its local header. Null if they don't reach that far. */
export const entryData = (bytes: Uint8Array, entry: ZipEntry): Uint8Array | null => {
	if (bytes.length < 30 || u32(bytes, 0) !== 0x04034b50) {
		return null
	}

	const start = 30 + u16(bytes, 26) + u16(bytes, 28)
	return start + entry.packed <= bytes.length ? bytes.subarray(start, start + entry.packed) : null
}

/** A file's contents from its packed bytes, or null if the zip isn't what it said. */
export const unpack = async (data: Uint8Array, entry: ZipEntry): Promise<ArrayBuffer | null> => {
	let out: ArrayBuffer

	if (entry.method === 0) {
		out = new Uint8Array(data).buffer
	} else if (entry.method === 8) {
		const stream = new Blob([data as Uint8Array<ArrayBuffer>])
			.stream()
			.pipeThrough(new DecompressionStream("deflate-raw"))
		out = await new Response(stream).arrayBuffer()
	} else {
		return null
	}

	return out.byteLength === entry.size ? out : null
}

interface State {
	client: Client
	version: string
	checked: number
	packages: Record<string, PackageInfo>
}

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0

const readPackage = (value: unknown): PackageInfo | null =>
	isRecord(value) && typeof value["md5"] === "string" && isCount(value["size"])
		? { md5: value["md5"], size: value["size"] }
		: null

/** Older versions saved it without the client, which is put back from the key. */
const readState = (value: unknown): Omit<State, "client"> | null => {
	if (!isRecord(value) || typeof value["version"] !== "string" || typeof value["checked"] !== "number") {
		return null
	}

	const packages: Record<string, PackageInfo> = {}

	for (const [name, info] of Object.entries(isRecord(value["packages"]) ? value["packages"] : {})) {
		const read = readPackage(info)

		if (!read) {
			return null
		}

		packages[name] = read
	}

	return { version: value["version"], checked: value["checked"], packages }
}

const readEntry = (value: unknown): ZipEntry | null =>
	isRecord(value) &&
	isCount(value["offset"]) &&
	isCount(value["packed"]) &&
	isCount(value["size"]) &&
	isCount(value["method"]) &&
	isCount(value["head"])
		? {
				offset: value["offset"],
				packed: value["packed"],
				size: value["size"],
				method: value["method"],
				head: value["head"],
			}
		: null

const readDirectory = (value: unknown): Record<string, ZipEntry> | null => {
	if (!isRecord(value)) {
		return null
	}

	const entries: Record<string, ZipEntry> = {}

	for (const [path, entry] of Object.entries(value)) {
		const read = readEntry(entry)

		if (!read) {
			return null
		}

		entries[path] = read
	}

	return entries
}

const readBuffer = (value: unknown): ArrayBuffer | null => (value instanceof ArrayBuffer ? value : null)

// Its own database, so its keys never mix with the asset cache's.
const CLIENT_DB = defineDb({
	name: "rebtroblox-client",
	version: 1,
	// Each client's state, directories and files, told apart by key.
	stores: { content: { read: (value: unknown): unknown => value } },
})

const openDb = () => openPageDb(CLIENT_DB)

const read = async <T>(key: string, reader: Reader<T>): Promise<T | null> => {
	const db = await openDb()

	try {
		return reader(await must(db).transaction("content").store("content").get(key))
	} catch {
		return null
	}
}

const write = async (key: string, value: Omit<State, "client"> | Record<string, ZipEntry> | ArrayBuffer) => {
	const db = await openDb()

	try {
		db?.transaction("content", "readwrite").store("content").put(value, key)
	} catch {}
}

/** Whether a saved key is one of this client's directories or files from a package it no longer has. */
export const isStaleKey = (client: Client, key: unknown, current: ReadonlySet<string>): boolean => {
	const md5 = String(key).match(new RegExp(`^${CLIENTS[client].prefix}(?:dir|file):([0-9a-f]{32})`))?.[1]
	return !!md5 && !current.has(md5)
}

/** Drops directories and files of packages the current client no longer has. */
const prune = async (client: Client, packages: Record<string, PackageInfo>) => {
	const db = await openDb()
	const current = new Set(Object.values(packages).map((info) => info.md5))

	try {
		const store = must(db).transaction("content", "readwrite").store("content")

		for (const key of await store.getAllKeys()) {
			if (isStaleKey(client, key, current)) {
				store.delete(key)
			}
		}
	} catch {}
}

const fetchRange = async (url: string, start: number, end: number): Promise<Uint8Array | null> => {
	const res = await fetchFile(url, { headers: { Range: `bytes=${start}-${end - 1}` } }).catch(() => null)

	// A server that ignores the range would send the whole package.
	if (res?.status !== HttpStatus.PartialContent) {
		void res?.body?.cancel().catch(() => {})
		return null
	}

	const bytes = new Uint8Array(await res.arrayBuffer())
	return bytes.length === end - start ? bytes : null
}

const fetchState = async (client: Client, kept: State | null): Promise<State | null> => {
	const res = await fetchFile(CLIENTS[client].versionUrl)
	const json: unknown = res.ok ? await res.json() : null
	const version = field(json, "clientVersionUpload")

	if (typeof version !== "string" || !/^version-[0-9a-f]+$/.test(version)) {
		return null
	}

	if (kept?.version === version) {
		return { ...kept, checked: Date.now() }
	}

	const manifest = await fetchFile(`${SETUP_URL}${version}-rbxPkgManifest.txt`)
	const packages = manifest.ok ? parseManifest(await manifest.text()) : {}

	return Object.keys(packages).length ? { client, version, checked: Date.now(), packages } : null
}

const statePromises: Partial<Record<Client, Promise<State | null>>> = {}

const currentState = (client: Client) =>
	(statePromises[client] ??= (async () => {
		const saved = await read(`${CLIENTS[client].prefix}state`, readState)
		// Saved before the client was written down.
		const kept = saved && { ...saved, client }

		if (kept && Date.now() - kept.checked < VERSION_LIFE) {
			return kept
		}

		const fresh = await fetchState(client, kept).catch(() => null)

		if (!fresh) {
			// An older client's files are still better than none.
			return kept
		}

		void write(`${CLIENTS[client].prefix}state`, fresh)

		if (kept && kept.version !== fresh.version) {
			void prune(client, fresh.packages)
		}

		return fresh
	})())

const memo = <T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>) => {
	let promise = cache.get(key)

	if (!promise) {
		promise = load().catch(() => null as T)
		cache.set(key, promise)
	}

	return promise
}

const directories = new Map<string, Promise<Record<string, ZipEntry> | null>>()
const files = new Map<string, Promise<ArrayBuffer | null>>()

const directory = (state: State, name: string, info: PackageInfo) =>
	memo(directories, `${state.client}:${info.md5}`, async () => {
		const key = `${CLIENTS[state.client].prefix}dir:${info.md5}`
		const kept = await read(key, readDirectory)

		if (kept) {
			return kept
		}

		const url = `${SETUP_URL}${state.version}-${name}`
		const tail = await fetchRange(url, Math.max(0, info.size - TAIL), info.size)
		const place = tail && findDirectory(tail)
		const bytes = place && (await fetchRange(url, place.offset, place.offset + place.length))

		if (!bytes) {
			return null
		}

		const entries = parseDirectory(bytes)
		void write(key, entries)
		return entries
	})

const extract = (state: State, name: string, info: PackageInfo, path: string, entry: ZipEntry) =>
	memo(files, `${state.client}:${info.md5}/${path}`, async () => {
		const key = `${CLIENTS[state.client].prefix}file:${info.md5}/${path}`
		const kept = await read(key, readBuffer)

		if (kept) {
			return kept
		}

		const url = `${SETUP_URL}${state.version}-${name}`
		const end = (slack: number) => Math.min(info.size, entry.offset + entry.head + slack + entry.packed)
		let bytes = await fetchRange(url, entry.offset, end(LOCAL_SLACK))
		let data = bytes && entryData(bytes, entry)

		if (bytes && !data && bytes.length >= 30) {
			// A longer extra field than usual: read again, now knowing its length.
			bytes = await fetchRange(url, entry.offset, end(u16(bytes, 28)))
			data = bytes && entryData(bytes, entry)
		}

		const file = data && (await unpack(data, entry))

		if (file) {
			void write(key, file)
		}

		return file
	})

/** An rbxasset:// file from the current Roblox client's packages. Null if it has none or they can't be reached. */
export const loadClientFile = async (url: string): Promise<ArrayBuffer | null> => {
	const path = clientPath(url)
	const state = path && (await currentState("player"))

	if (!path || !state) {
		return null
	}

	const [root, rest] = path

	for (const name of PACKAGES[root] ?? []) {
		const file = await packageFile(state, name, rest)

		if (file !== undefined) {
			return file
		}
	}

	return null
}

/** A file from one package, or undefined if the package doesn't have it. */
const packageFile = async (state: State, name: string, path: string) => {
	const info = state.packages[name]
	const entry = info && (await directory(state, name, info))?.[path]
	return info && entry ? extract(state, name, info, path, entry) : undefined
}

/** A file from one of the current Studio's packages, by its lowercase path. Null if missing or unreachable. */
export const loadStudioFile = async (name: string, path: string): Promise<ArrayBuffer | null> => {
	const state = await currentState("studio")
	return (state && (await packageFile(state, name, path))) ?? null
}
