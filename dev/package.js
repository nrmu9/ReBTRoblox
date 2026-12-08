"use strict"

// Zipped here with sorted entries and a fixed timestamp so any OS makes a byte-identical archive.

const { fork } = require("node:child_process")
const fs = require("node:fs")
const path = require("node:path")
const zlib = require("node:zlib")

const ROOT = path.join(__dirname, "..")
const OUT = path.join(ROOT, "artifacts")

// Not dist/, so packaging never replaces the build loaded in the browser.
const STAGE = "artifacts/.build"

const EXTENSIONS = { firefox: "xpi", chrome: "zip" }

// 1980-01-01 00:00:00, the earliest a dos timestamp can express.
const DOS_DATE = 0x21
const DOS_TIME = 0

// Never inside artifacts/, which the release uploads: the maps decode users' stacks (dev/decodeStack.js).
const mapsDir = (version, target) => `sourcemaps/${version}/${target}`

const build = (target, out, maps, extra) =>
	new Promise((resolve, reject) => {
		const child = fork(
			path.join(__dirname, "build.js"),
			[`--target=${target}`, `--out=${out}`, `--maps=${maps}`, ...extra],
			{
				stdio: "inherit",
			},
		)

		child.on("exit", (code) => {
			if (code) {
				reject(new Error(`build failed for ${target}`))
			} else {
				resolve()
			}
		})
	})

const collect = (dir, prefix = "") => {
	const entries = fs
		.readdirSync(dir, { withFileTypes: true })
		.toSorted((a, b) => (a.name < b.name ? -1 : 1))
	const files = []

	for (const entry of entries) {
		const full = path.join(dir, entry.name)
		const name = prefix + entry.name

		if (entry.isDirectory()) {
			files.push(...collect(full, `${name}/`))
		} else if (entry.isFile()) {
			files.push({ name: name, data: fs.readFileSync(full) })
		}
	}

	return files
}

const zip = (files) => {
	const body = []
	const central = []
	let offset = 0

	for (const file of files) {
		const name = Buffer.from(file.name, "utf8")
		const crc = zlib.crc32(file.data)
		const deflated = zlib.deflateRawSync(file.data, { level: 9 })

		// Already compressed assets come out bigger deflated, so store those.
		const stored = deflated.length >= file.data.length
		const data = stored ? file.data : deflated
		const method = stored ? 0 : 8

		const local = Buffer.alloc(30)
		local.writeUInt32LE(0x04034b50, 0)
		local.writeUInt16LE(20, 4)
		local.writeUInt16LE(0x800, 6) // names are utf-8
		local.writeUInt16LE(method, 8)
		local.writeUInt16LE(DOS_TIME, 10)
		local.writeUInt16LE(DOS_DATE, 12)
		local.writeUInt32LE(crc, 14)
		local.writeUInt32LE(data.length, 18)
		local.writeUInt32LE(file.data.length, 22)
		local.writeUInt16LE(name.length, 26)
		local.writeUInt16LE(0, 28)

		body.push(local, name, data)

		const entry = Buffer.alloc(46)
		entry.writeUInt32LE(0x02014b50, 0)
		entry.writeUInt16LE(20, 4)
		entry.writeUInt16LE(20, 6)
		entry.writeUInt16LE(0x800, 8)
		entry.writeUInt16LE(method, 10)
		entry.writeUInt16LE(DOS_TIME, 12)
		entry.writeUInt16LE(DOS_DATE, 14)
		entry.writeUInt32LE(crc, 16)
		entry.writeUInt32LE(data.length, 20)
		entry.writeUInt32LE(file.data.length, 24)
		entry.writeUInt16LE(name.length, 28)
		entry.writeUInt32LE(0, 30) // extra and comment lengths
		entry.writeUInt32LE(0, 34) // disk number and internal attributes
		entry.writeUInt32LE(0, 38) // external attributes
		entry.writeUInt32LE(offset, 42)

		central.push(entry, name)
		offset += local.length + name.length + data.length
	}

	const directory = Buffer.concat(central)

	const end = Buffer.alloc(22)
	end.writeUInt32LE(0x06054b50, 0)
	end.writeUInt16LE(0, 4)
	end.writeUInt16LE(0, 6)
	end.writeUInt16LE(files.length, 8)
	end.writeUInt16LE(files.length, 10)
	end.writeUInt32LE(directory.length, 12)
	end.writeUInt32LE(offset, 16)
	end.writeUInt16LE(0, 20)

	return Buffer.concat([...body, directory, end])
}

const run = async () => {
	const args = process.argv.slice(2)
	const only = (args.find((arg) => arg.startsWith("--target=")) || "").split("=")[1]
	const targets = only ? [only] : Object.keys(EXTENSIONS)

	const { name: pkgName, version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"))

	for (const target of targets) {
		if (!EXTENSIONS[target]) {
			throw new Error(`unknown target ${target}`)
		}
	}

	fs.rmSync(OUT, { recursive: true, force: true })
	fs.mkdirSync(OUT, { recursive: true })

	const written = []

	for (const target of targets) {
		await build(
			target,
			STAGE,
			mapsDir(version, target),
			args.filter((arg) => arg === "--summary"),
		)

		const name = `${pkgName}-${version}-${target}.${EXTENSIONS[target]}`
		const archive = zip(collect(path.join(ROOT, STAGE)))

		fs.writeFileSync(path.join(OUT, name), archive)
		written.push(name)

		console.log(`packaged artifacts/${name} (${(archive.length / 1024).toFixed(0)} kb)`)
	}

	// Same format as sha256sum, so `sha256sum -c SHA256SUMS` verifies a download.
	const sums = written
		.map((name) => {
			const digest = require("node:crypto")
				.createHash("sha256")
				.update(fs.readFileSync(path.join(OUT, name)))
				.digest("hex")

			return `${digest}  ${name}`
		})
		.join("\n")

	fs.writeFileSync(path.join(OUT, "SHA256SUMS"), sums + "\n")

	fs.rmSync(path.join(ROOT, STAGE), { recursive: true, force: true })
}

run().catch((err) => {
	console.error(err)
	process.exit(1)
})
