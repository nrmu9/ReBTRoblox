"use strict"

const esbuild = require("esbuild")
const fs = require("node:fs")
const path = require("node:path")
const { defines } = require("./defines")
const { shiftColumns } = require("./sourcemap")

const ROOT = path.join(__dirname, "..")
const BRIDGE_ORIGIN = "http://127.0.0.1:8787/*"

const args = process.argv.slice(2)
const dev = args.includes("--dev")
const watch = args.includes("--watch")
const target = (args.find((arg) => arg.startsWith("--target=")) || "--target=firefox").split("=")[1]

const OUT = path.join(ROOT, (args.find((arg) => arg.startsWith("--out=")) || "--out=dist").split("=")[1])
// Release maps sit beside the package rather than in it. They decode stacks from users' error logs.
const MAPS = path.join(
	ROOT,
	args.find((arg) => arg.startsWith("--maps="))?.split("=")[1] ?? `${path.relative(ROOT, OUT)}.maps`,
)

// Bitwarden's Firefox passkeys fail in Creator Hub's 2-step frame. Chrome dev builds can opt in to test the proxy.
const PASSKEY_PROXY = target === "firefox" || (dev && args.includes("--passkey-proxy"))
// The challenge page's page world script and content script, for the frame and the popup that signs.
const PASSKEY_FRAME = "passkeyFrame"
const PASSKEY_RELAY = "passkeyRelay"

// main is a classic script too: as a module Firefox ran it after Roblox had painted.
const CLASSIC = ["content", ...(PASSKEY_PROXY ? [PASSKEY_FRAME, PASSKEY_RELAY] : [])]
const ASSETS = ["css", "res"]
// The oldest browsers the manifests install on, which the code is built for.
const FIREFOX_MIN = 140
const CHROME_MIN = 125

const LAZY_DIR = "lazy"
// js/pages/<group>.js: a group of pages' features (src/features/pageGroups.ts).
const PAGES_DIR = "pages"
// js/inject-pages/<group>.js: a group's page world code (src/pageWorld/pages), beside inject.js.
const INJECT_PAGES_DIR = "inject-pages"
// Minified sizes. Each tab parses these scripts before Roblox's own scripts run.
const BUDGETS = { "main.js": 355 * 1024, "inject.js": 90 * 1024 }
// Minified CSS. base is what every www.roblox.com page gets before first paint (baseCss.json). total is all of it.
const CSS_BUDGETS = { base: 115 * 1024, total: 260 * 1024 }
const report = args.includes("--report")
const LICENSES_FILE = "THIRD_PARTY_LICENSES.txt"

const SRC = path.join(ROOT, "src")
const entry = (name) => path.join(SRC, "entries", `${name}.ts`)
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"))

/** Release CSS is minified and lowered for the oldest browsers, which also warns on syntax they lack. */
const minifyCss = (css, file) => {
	const result = esbuild.transformSync(css, {
		loader: "css",
		minify: true,
		target: shared.target,
		sourcefile: `css/${slash(file)}`,
		logLevel: "silent",
	})

	for (const warning of result.warnings) {
		console.warn(`warning: css/${slash(file)}: ${warning.text}`)
	}

	return result.code
}

const cssSizes = {}

const copyAssets = () => {
	for (const dir of ASSETS) {
		const from = path.join(ROOT, dir)
		if (fs.existsSync(from)) {
			fs.cpSync(from, path.join(OUT, dir), { recursive: true })
		}
	}

	for (const file of fs.readdirSync(path.join(OUT, "css"), { recursive: true }).map(String)) {
		const cssPath = path.join(OUT, "css", file)

		if (!cssPath.endsWith(".css")) {
			continue
		}

		const css = fs.readFileSync(cssPath, "utf8")
		let fixed = dev ? css : minifyCss(css, file)

		// Chrome resolves urls in manifest-injected css against the page, so /res/ would ask roblox.com.
		if (target === "chrome") {
			fixed = fixed.replace(
				/url\((["']?)\/res\//g,
				"url($1chrome-extension://__MSG_@@extension_id__/res/",
			)
		}

		if (fixed !== css) {
			fs.writeFileSync(cssPath, fixed)
		}

		cssSizes[slash(file)] = Buffer.byteLength(fixed)
	}
}

/** The licence of every runtime dependency, as MIT and the like ask their notice to ship with the code. */
const writeLicenses = () => {
	const { dependencies = {} } = readJson("package.json")
	const texts = Object.keys(dependencies)
		.toSorted()
		.map((name) => {
			const dir = path.join(ROOT, "node_modules", name)
			const file = fs.existsSync(dir)
				? fs.readdirSync(dir).find((child) => /^licen[cs]e(\.(md|txt))?$/i.test(child))
				: null

			if (!file) {
				throw new Error(`node_modules/${name} has no LICENSE file to ship`)
			}

			return `${name}\n${"=".repeat(name.length)}\n\n${fs.readFileSync(path.join(dir, file), "utf8").trim()}\n`
		})

	fs.writeFileSync(path.join(OUT, LICENSES_FILE), texts.join("\n\n"))
}

const TARGETS = {
	firefox: {
		manifest_version: 2,
		apply(manifest, shared) {
			manifest.browser_action = { default_title: shared.action_title, default_icon: shared.icons }
			// data_collection_permissions needs 140, or 142 on Android. AMO warns on a lower floor.
			manifest.browser_specific_settings = {
				gecko: {
					id: "btroblox@nrmu.eu",
					strict_min_version: `${FIREFOX_MIN}.0`,
					data_collection_permissions: { required: ["none"] },
				},
				gecko_android: {
					strict_min_version: "142.0",
				},
			}
			// MV2 has no host_permissions: hosts go in permissions. unlimitedStorage asks existing users again on update.
			manifest.permissions = [...shared.host_permissions, "unlimitedStorage", ...shared.permissions]
			// A page reached without a reload gets its page world code from a script tag.
			manifest.web_accessible_resources = [
				...shared.web_accessible_resources,
				`/js/${INJECT_PAGES_DIR}/*`,
			]
		},
	},

	chrome: {
		manifest_version: 3,
		apply(manifest, shared) {
			// 125 for anchor positioning on the profile, the newest feature used.
			manifest.minimum_chrome_version = String(CHROME_MIN)
			manifest.incognito = "split"
			manifest.action = { default_title: shared.action_title, default_icon: shared.icons }
			// DNR: see src/platform/netRules.ts. Alarms: Chrome stops an idle service worker's timers.
			// unlimitedStorage: the transaction history and its backup outgrow 10 MB. It shows no permission warning.
			manifest.permissions = [
				"declarativeNetRequestWithHostAccess",
				"alarms",
				"unlimitedStorage",
				...shared.permissions,
			]
			manifest.host_permissions = shared.host_permissions
			// Chrome resolves dynamic imports only for web accessible resources.
			manifest.web_accessible_resources = [
				{
					resources: [
						...shared.web_accessible_resources,
						`/js/${LAZY_DIR}/*`,
						`/js/${PAGES_DIR}/*`,
						`/js/${INJECT_PAGES_DIR}/*`,
					],
					matches: ["*://*.roblox.com/*"],
				},
			]
		},
	},
}

// Shared with src/runtime/page.ts. Read again for each manifest because watch mode rewrites it on edits.
let PAGES = readJson("src/runtime/pages.json")
let BASE_CSS = readJson("src/runtime/baseCss.json")
const DEFAULT_HOSTS = ["www.roblox.com", "web.roblox.com"]

const hostOf = (pattern) => pattern.split("/")[2]

const patterns = (hosts, paths) => hosts.flatMap((host) => paths.map((pattern) => `*://${host}${pattern}`))

/** The manifest adds CSS before first paint. Added from content.js it landed after Roblox had drawn. */
const addBaseStylesheets = (manifest) => {
	for (const entry of manifest.content_scripts) {
		if (entry.world === "MAIN") {
			continue
		}

		const host = entry.matches.every((match) => hostOf(match) === "create.roblox.com")
			? "create.roblox.com"
			: "default"

		entry.css = [...new Set([...(entry.css ?? []), ...BASE_CSS[host].map((file) => `css/${file}`)])]
	}
}

/**
 * Scripts run in the top frame only. FRAME_PAGES get their own entries that include frames. The other
 * entries leave those pages out so no frame runs a script twice.
 */
const addFramePages = (manifest, framePages) => {
	const framed = framePages.map((name) => PAGES[name])
	const paths = framed.flatMap((page) => page.paths)
	const excluded = framed.flatMap((page) => page.excludePaths ?? [])
	const entries = []

	for (const entry of manifest.content_scripts) {
		entries.push(entry)

		const hosts = DEFAULT_HOSTS.filter((host) =>
			entry.matches.some((match) => match.includes(`://${host}/`)),
		)

		if (!hosts.length || !paths.length) {
			continue
		}

		entries.push({
			...entry,
			matches: patterns(hosts, paths),
			exclude_matches: [...(entry.exclude_matches ?? []), ...patterns(hosts, excluded)],
			all_frames: true,
		})
		entry.exclude_matches = [...(entry.exclude_matches ?? []), ...patterns(hosts, paths)]
	}

	manifest.content_scripts = entries
}

/** Each page's features (js/pages/<group>.js) and stylesheets, added at document_start like main.js. */
const addPageEntries = (manifest, { pageGroups, framePages, pageWorldGroups, pageWorldHosts }) => {
	for (const [group, host] of Object.entries(pageWorldHosts)) {
		manifest.content_scripts.push({
			matches: [`*://${host}/*`],
			js: [`js/${INJECT_PAGES_DIR}/${group}.js`],
			run_at: "document_start",
			all_frames: false,
			world: "MAIN",
		})
	}

	for (const [name, page] of Object.entries(PAGES)) {
		const group = pageGroups[name]
		const css = dev ? [] : page.css.map((file) => `css/${file}`)

		if (!page.paths || (!group && !css.length)) {
			continue
		}

		const hosts = page.domainMatches ?? DEFAULT_HOSTS
		const where = {
			matches: patterns(hosts, page.paths),
			...(page.excludePaths && { exclude_matches: patterns(hosts, page.excludePaths) }),
		}

		manifest.content_scripts.push({
			...where,
			...(group && { js: [`js/${PAGES_DIR}/${group}.js`] }),
			...(css.length && { css }),
			run_at: "document_start",
			all_frames: framePages.includes(name),
		})

		if (pageWorldGroups.includes(group) && !Object.hasOwn(pageWorldHosts, group)) {
			manifest.content_scripts.push({
				...where,
				js: [`js/${INJECT_PAGES_DIR}/${group}.js`],
				run_at: "document_start",
				all_frames: framePages.includes(name),
				world: "MAIN",
			})
		}
	}
}

const writeManifest = (layout) => {
	PAGES = readJson("src/runtime/pages.json")
	BASE_CSS = readJson("src/runtime/baseCss.json")
	const shared = readJson("manifest.json")
	const { version } = readJson("package.json")
	const spec = TARGETS[target]

	if (!spec) {
		throw new Error(`unknown target ${target}`)
	}

	const { action_title, permissions, host_permissions, web_accessible_resources, ...rest } = shared

	const manifest = {
		manifest_version: spec.manifest_version,
		...rest,
		version,
	}

	// AMO rejects longer fields, and only after the release tag is pushed.
	const LIMITS = { name: 45, short_name: 12, description: 132 }

	for (const [key, limit] of Object.entries(LIMITS)) {
		if (manifest[key] && manifest[key].length > limit) {
			throw new Error(
				`manifest ${key} is ${manifest[key].length} characters, over the ${limit} AMO allows`,
			)
		}
	}

	spec.apply(manifest, shared)

	manifest.background =
		target === "chrome" ? { service_worker: "js/background.js" } : { scripts: ["js/background.js"] }

	for (const entry of manifest.content_scripts) {
		entry.js = entry.world === "MAIN" ? ["js/inject.js"] : ["js/content.js", "js/main.js"]
	}

	if (!dev) {
		addBaseStylesheets(manifest)
	}

	addFramePages(manifest, layout.framePages)
	addPageEntries(manifest, layout)

	// Frames too: the www.roblox.com entries above stay in the top frame.
	if (PASSKEY_PROXY) {
		const challenge = {
			matches: ["https://www.roblox.com/challenge/cdn/hybrid*"],
			run_at: "document_start",
			all_frames: true,
		}

		manifest.content_scripts.push(
			{ ...challenge, js: [`js/${PASSKEY_FRAME}.js`], world: "MAIN" },
			{ ...challenge, js: [`js/${PASSKEY_RELAY}.js`] },
		)
	}

	if (dev) {
		const hosts = target === "chrome" ? "host_permissions" : "permissions"

		manifest.name = "ReBTRoblox DEV"
		manifest.short_name = "ReBTRoblox_DEV"

		// Only the MV2 build talks to the bridge.
		if (target === "firefox") {
			manifest[hosts] = [...manifest[hosts], BRIDGE_ORIGIN]
		}
		manifest.permissions = [...new Set([...manifest.permissions, "tabs"])]

		if (target === "firefox") {
			manifest.content_security_policy = "script-src 'self' 'unsafe-eval'; object-src 'self'"
		}
	}

	fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, "\t") + "\n")
}

const shared = {
	bundle: true,
	outdir: path.join(OUT, "js"),
	target: target === "chrome" ? `chrome${CHROME_MIN}` : `firefox${FIREFOX_MIN}`,
	// Unminified, the eager bundle loaded too late for page hooks to catch Roblox's render.
	sourcemap: dev ? "linked" : "external",
	minify: true,
	// three.js's @license header stays in the file that holds it. The full texts are in LICENSES_FILE.
	legalComments: "eof",
	logLevel: "info",
	alias: { "@": path.join(ROOT, "src") },
	// __DEV__ is folded so dev-only code drops. Runtime IS_DEV_MODE alone would ship the bridge.
	define: defines({ target, dev, passkeyProxy: PASSKEY_PROXY }),
}

const moduleId = (file) => {
	const relative = path.relative(SRC, file)

	return relative.startsWith("..") || path.isAbsolute(relative) || !/\.tsx?$/.test(relative)
		? null
		: relative.split(path.sep).join("/")
}

const lazyFile = (id) => `js/${LAZY_DIR}/${id.replace(/\.tsx?$/, "")}.js`

const LAZY_IMPORT = /import\("btr-lazy:([^"]+)"\)/g

// Plain data and functions with no state of their own, so the scripts that use them each have a copy.
const STATELESS = new Set([
	"api/check.ts",
	"api/enums.ts",
	"api/http.ts",
	"engine/Constants.ts",
	"features/avatar/itemTypes.ts",
	"features/hiddenPages/parse.ts",
	"features/spending/data.ts",
	"platform/pageInput.ts",
	"util/date.ts",
	"util/delay.ts",
	"util/time.ts",
])

// Endpoint tables have no state either. src/api/index.ts loads them with import(), and page code may import
// their parsers. Each gets a copy rather than main.js holding them.
const isEndpointTable = (id) => id.startsWith("api/endpoints/")

/** Shared by the builds. used stays null, which offers every module, until the page and lazy builds have run. */
const graph = {
	startup: new Set(),
	eager: new Set(),
	lazy: new Set(),
	used: null,
	// Page code that more than one script reaches. main.js holds it so there is one copy.
	promoted: new Set(),
	// Module sizes per output file, for the budget and --report.
	sizes: {},
}

const recordSizes = (metafile) => {
	for (const [file, output] of Object.entries(metafile.outputs)) {
		graph.sizes[slash(path.relative(path.join(OUT, "js"), path.resolve(file)))] = {
			bytes: output.bytes,
			inputs: Object.entries(output.inputs).map(([input, { bytesInOutput }]) => [input, bytesInOutput]),
		}
	}
}

const slash = (file) => file.split(path.sep).join("/")

/** import() of our own code: an entry of the lazy build, loaded from the extension when called. */
const lazyImports = {
	name: "lazy-imports",
	setup(build) {
		build.onResolve({ filter: /.*/ }, async (args) => {
			if (args.kind !== "dynamic-import" || args.pluginData?.inner) {
				return undefined
			}

			const resolved = await build.resolve(args.path, {
				kind: args.kind,
				importer: args.importer,
				resolveDir: args.resolveDir,
				pluginData: { inner: true },
			})
			const id = moduleId(resolved.path)

			if (resolved.errors.length || !id || id.startsWith("pages/")) {
				return undefined
			}

			graph.lazy.add(id)
			return { path: `btr-lazy:${id}`, external: true }
		})
	},
}

const writeClassic = (result) => {
	const edits = new Map()

	for (const file of result.outputFiles.filter((file) => file.path.endsWith(".js"))) {
		const fileEdits = []
		let line = 0
		let lineStart = 0
		let scanned = 0

		const text = file.text.replace(LAZY_IMPORT, (match, id, offset, whole) => {
			for (; scanned < offset; scanned++) {
				if (whole.charCodeAt(scanned) === 10) {
					line++
					lineStart = scanned + 1
				}
			}

			const replaced = `import(chrome.runtime.getURL(${JSON.stringify(lazyFile(id))}))`
			fileEdits.push({ line, column: offset - lineStart, delta: replaced.length - match.length })
			return replaced
		})

		if (text.includes("btr-lazy:")) {
			throw new Error(`${path.basename(file.path)}: a dynamic import was left unresolved`)
		}

		edits.set(`${file.path}.map`, fileEdits)
		fs.mkdirSync(path.dirname(file.path), { recursive: true })
		fs.writeFileSync(file.path, text)
	}

	for (const file of result.outputFiles.filter((file) => !file.path.endsWith(".js"))) {
		const text = file.path.endsWith(".map")
			? JSON.stringify(shiftColumns(JSON.parse(file.text), edits.get(file.path) ?? []))
			: file.contents
		fs.mkdirSync(path.dirname(file.path), { recursive: true })
		fs.writeFileSync(file.path, text)
	}

	recordSizes(result.metafile)
}

/** Modules lazy features use register themselves, so features share their state, not a copy. */
const startupBundle = {
	name: "startup-bundle",
	setup(build) {
		build.onLoad({ filter: /\.tsx?$/ }, (args) => {
			const id = moduleId(args.path)
			const register = id && (!graph.used || graph.used.has(id))
			const promote = args.path === entry("main") && graph.promoted.size

			if (!register && !promote) {
				return undefined
			}

			let contents = fs.readFileSync(args.path, "utf8")

			if (register) {
				const self = JSON.stringify(`./${path.basename(args.path)}`)
				contents +=
					`\nimport * as __btrSelf from ${self}\n` +
					`;((globalThis as any).__btrModules ??= {})[${JSON.stringify(id)}] = __btrSelf\n`
			}

			if (promote) {
				// Sorted, as the parallel builds that find them finish in any order.
				contents += [...graph.promoted]
					.toSorted()
					.map((shared) => `\nimport "@/${shared}"`)
					.join("")
			}

			return { contents, loader: args.path.endsWith("x") ? "tsx" : "ts" }
		})

		build.onEnd((result) => {
			if (result.errors.length) {
				return
			}

			writeClassic(result)

			const { inputs } = result.metafile
			graph.startup = new Set()
			graph.eager = new Set()

			for (const key of Object.keys(inputs)) {
				const id = moduleId(path.join(ROOT, key))
				if (id) {
					graph.startup.add(id)
				}
			}

			// What runs from the start, rather than when a page's code does.
			const walk = (key) => {
				const id = moduleId(path.join(ROOT, key))

				if (!inputs[key] || (id && graph.eager.has(id))) {
					return
				}

				if (id) {
					graph.eager.add(id)
				}

				for (const imported of inputs[key].imports) {
					if (imported.kind === "import-statement") {
						walk(imported.path)
					}
				}
			}

			walk(slash(path.relative(ROOT, entry("main"))))

			// The other build would make a second copy of it, with its own state.
			const both = [...graph.lazy].filter((id) => graph.startup.has(id))

			if (both.length) {
				throw new Error(
					`main.js has ${both.join(", ")} already, so import it statically rather than with import()`,
				)
			}

			const pageCode = [...graph.startup].filter((id) => id.startsWith(`${GROUPS_ID}/`))

			if (pageCode.length) {
				throw new Error(
					`main.js imports ${pageCode.join(", ")}: page code comes only from its page script`,
				)
			}
		})
	},
}

/** Lazy features and page scripts read main.js's modules from its registry rather than bundling them again. */
const shareStartup = (used) => ({
	name: "share-startup",
	setup(build) {
		build.onResolve({ filter: /.*/ }, async (args) => {
			if (args.kind === "entry-point" || args.pluginData?.inner) {
				return undefined
			}

			const resolved = await build.resolve(args.path, {
				kind: args.kind,
				importer: args.importer,
				resolveDir: args.resolveDir,
				pluginData: { inner: true },
			})
			const id = moduleId(resolved.path)

			if (resolved.errors.length || !id || STATELESS.has(id) || !graph.startup.has(id)) {
				return undefined
			}

			if (!graph.eager.has(id)) {
				return {
					errors: [
						{
							text: `${id} is in main.js but only runs with a page's code, so an optional feature can't use it`,
						},
					],
				}
			}

			used?.add(id)
			return { path: id, namespace: "btr-shared" }
		})

		build.onLoad({ filter: /.*/, namespace: "btr-shared" }, (args) => ({
			contents: `module.exports = globalThis.__btrModules[${JSON.stringify(args.path)}]`,
			loader: "js",
		}))
	},
})

const startupConfig = {
	...shared,
	entryPoints: [entry("main")],
	format: "iife",
	write: false,
	metafile: true,
	// content.js sets __btrStart. "use strict" comes first because esbuild's own isn't a directive inside the if.
	banner: { js: '"use strict";if(globalThis.__btrStart){' },
	footer: { js: "}" },
	plugins: [lazyImports, startupBundle],
}

const lazyConfig = (used) => ({
	...shared,
	entryPoints: Object.fromEntries(
		[...graph.lazy]
			.toSorted()
			.map((id) => [lazyFile(id).slice("js/".length, -".js".length), path.join(SRC, id)]),
	),
	format: "esm",
	splitting: true,
	chunkNames: `${LAZY_DIR}/chunk-[hash]`,
	logLevel: "warning",
	plugins: [shareStartup(used)],
})

// src/runtime/pageScripts.ts reads these names. Page scripts register rather than run, so their
// manifest order next to main.js doesn't matter. main.js runs each one once.
const pageConfig = (group, used) => ({
	...shared,
	entryPoints: { [`${PAGES_DIR}/${group}`]: path.join(GROUPS_DIR, `${group}.ts`) },
	format: "iife",
	globalName: "__btrPage",
	write: false,
	metafile: true,
	logLevel: "warning",
	banner: { js: `(globalThis.__btrPageCode??={})[${JSON.stringify(group)}]=()=>{"use strict";` },
	footer: { js: `return __btrPage};globalThis.__btrPageArrived?.(${JSON.stringify(group)})` },
	plugins: [
		lazyImports,
		shareStartup(used),
		{
			name: "write",
			setup: (build) => build.onEnd((result) => !result.errors.length && writeClassic(result)),
		},
	],
})

const GROUPS_ID = "features/pages"
const GROUPS_DIR = path.join(SRC, GROUPS_ID)

/** The page script layout from src/features/pageGroups.ts, which may import types only. */
const readPageGroups = async () => {
	const file = path.join(SRC, "features", "pageGroups.ts")
	const result = await esbuild.build({
		entryPoints: [file],
		write: false,
		format: "cjs",
		logLevel: "silent",
	})
	const module = { exports: {} }
	const noImports = () => {
		throw new Error("src/features/pageGroups.ts may import types only")
	}

	// oxlint-disable-next-line eslint/no-new-func -- runs our own pageGroups.ts at build time
	new Function("module", "exports", "require", result.outputFiles[0].text)(
		module,
		module.exports,
		noImports,
	)

	const {
		PAGE_GROUPS: pageGroups,
		FRAME_PAGES: framePages,
		PAGE_WORLD_GROUPS: pageWorldGroups,
		PAGE_WORLD_HOSTS: pageWorldHosts,
	} = module.exports
	const groups = [...new Set(Object.values(pageGroups))].toSorted()
	const files = fs
		.readdirSync(GROUPS_DIR)
		.map((name) => name.replace(/\.ts$/, ""))
		.toSorted()

	if (groups.join() !== files.join()) {
		throw new Error(
			`src/features/pages has ${files.join(", ")}, but PAGE_GROUPS names ${groups.join(", ")}`,
		)
	}

	const pageWorldFiles = fs
		.readdirSync(PAGE_WORLD_DIR)
		.map((name) => name.replace(/.ts$/, ""))
		.toSorted()

	if (pageWorldFiles.join() !== [...pageWorldGroups].toSorted().join()) {
		throw new Error(
			`src/pageWorld/pages has ${pageWorldFiles.join(", ")}, but PAGE_WORLD_GROUPS names ${pageWorldGroups.join(", ")}`,
		)
	}

	const strays = pageWorldGroups.filter((group) => !groups.includes(group))

	if (strays.length) {
		throw new Error(`PAGE_WORLD_GROUPS names ${strays.join(", ")}, which PAGE_GROUPS doesn't`)
	}

	// A host-wide group's pages must all be on its host, or some of them would go without its code.
	for (const [group, host] of Object.entries(pageWorldHosts)) {
		const away = Object.keys(pageGroups).filter(
			(name) => pageGroups[name] === group && !PAGES[name]?.domainMatches?.includes(host),
		)

		if (away.length) {
			throw new Error(`PAGE_WORLD_HOSTS puts ${group} on ${host}, but ${away.join(", ")} isn't there`)
		}
	}

	return { pageGroups, framePages, groups, pageWorldGroups, pageWorldHosts }
}

/** Every module outside main.js that each of these entries pulls in. */
const reachedBy = async (entries) => {
	const reach = new Map()

	await Promise.all(
		Object.entries(entries).map(async ([name, file]) => {
			const result = await esbuild.build({
				...shared,
				entryPoints: [file],
				format: "esm",
				write: false,
				metafile: true,
				logLevel: "silent",
				plugins: [lazyImports, shareStartup(null)],
			})

			for (const input of Object.keys(result.metafile.inputs)) {
				const id = moduleId(path.join(ROOT, input))

				if (id) {
					reach.set(id, [...(reach.get(id) ?? []), name])
				}
			}
		}),
	)

	return reach
}

/** Page code that two scripts would each copy with its own state unless main.js holds it. */
const sharedPageCode = async (groups) => {
	const reach = new Map()
	const seen = new Set()
	let entries = groups.map((group) => [`page:${group}`, path.join(GROUPS_DIR, `${group}.ts`)])

	// Page code can import() more lazy code, which is walked too.
	while (entries.length) {
		for (const [name] of entries) {
			seen.add(name)
		}

		for (const [id, by] of await reachedBy(Object.fromEntries(entries))) {
			reach.set(id, [...(reach.get(id) ?? []), ...by])
		}

		entries = [...graph.lazy]
			.filter((id) => !seen.has(`lazy:${id}`))
			.map((id) => [`lazy:${id}`, path.join(SRC, id)])
	}

	const promoted = new Set()

	for (const [id, by] of reach) {
		if (
			by.length > 1 &&
			!STATELESS.has(id) &&
			!isEndpointTable(id) &&
			by.some((name) => name.startsWith("page:"))
		) {
			if (graph.lazy.has(id)) {
				throw new Error(`${id} is loaded with import(), but ${by.join(", ")} import it statically`)
			}

			promoted.add(id)
		}
	}

	return promoted
}

/** main.js, the page scripts and the optional features, which each depend on the others' layout. */
const buildContent = async () => {
	const layout = await readPageGroups()
	graph.used = null
	graph.promoted = new Set()
	graph.lazy = new Set()

	await esbuild.build(startupConfig)
	graph.promoted = await sharedPageCode(layout.groups)

	if (graph.promoted.size) {
		await esbuild.build(startupConfig)
	}

	const used = new Set()
	await Promise.all([
		esbuild.build(lazyConfig(used)),
		...layout.groups.map((group) => esbuild.build(pageConfig(group, used))),
	])

	// Rebuilt to register only what the others use.
	graph.used = used
	await esbuild.build(startupConfig)

	return layout
}

const PAGE_WORLD_ID = "pageWorld/pages"
const PAGE_WORLD_DIR = path.join(SRC, PAGE_WORLD_ID)

/** inject.js's modules, and which of them the page world groups read from its registry. */
const injectGraph = { modules: new Set(), used: null }

/** inject.js registers the modules the groups use, so they share its hooks and state rather than copy them. */
const injectBundle = {
	name: "inject-bundle",
	setup(build) {
		build.onLoad({ filter: /\.tsx?$/ }, (args) => {
			const id = moduleId(args.path)

			if (!id || (injectGraph.used && !injectGraph.used.has(id))) {
				return undefined
			}

			const self = JSON.stringify(`./${path.basename(args.path)}`)
			const contents =
				fs.readFileSync(args.path, "utf8") +
				`\nimport * as __btrSelf from ${self}\n` +
				`;((globalThis as any).__btrInjectModules ??= {})[${JSON.stringify(id)}] = __btrSelf\n`

			return { contents, loader: args.path.endsWith("x") ? "tsx" : "ts" }
		})

		build.onEnd((result) => {
			if (result.errors.length) {
				return
			}

			writeClassic(result)
			injectGraph.modules = new Set(
				Object.keys(result.metafile.inputs)
					.map((key) => moduleId(path.join(ROOT, key)))
					.filter(Boolean),
			)

			const groupCode = [...injectGraph.modules].filter((id) => id.startsWith(`${PAGE_WORLD_ID}/`))

			if (groupCode.length) {
				throw new Error(
					`inject.js imports ${groupCode.join(", ")}: a group's code comes only from its file`,
				)
			}
		})
	},
}

const injectConfig = {
	...shared,
	entryPoints: [entry("inject")],
	format: "iife",
	write: false,
	metafile: true,
	plugins: [injectBundle],
}

/** A group's imports that inject.js has come from its registry, apart from STATELESS ones. */
const shareInject = (used) => ({
	name: "share-inject",
	setup(build) {
		build.onResolve({ filter: /.*/ }, async (args) => {
			if (args.kind === "entry-point" || args.pluginData?.inner) {
				return undefined
			}

			const resolved = await build.resolve(args.path, {
				kind: args.kind,
				importer: args.importer,
				resolveDir: args.resolveDir,
				pluginData: { inner: true },
			})
			const id = moduleId(resolved.path)

			if (resolved.errors.length || !id || STATELESS.has(id) || !injectGraph.modules.has(id)) {
				return undefined
			}

			// Then the group would hold none of its own code and inject.js would keep it all.
			if (path.dirname(args.importer) === PAGE_WORLD_DIR) {
				return {
					errors: [{ text: `${id} is in inject.js already, so it can't be a group's own code` }],
				}
			}

			used.add(id)
			return { path: id, namespace: "btr-inject-shared" }
		})

		build.onLoad({ filter: /.*/, namespace: "btr-inject-shared" }, (args) => ({
			contents: `module.exports = globalThis.__btrInjectModules[${JSON.stringify(args.path)}]`,
			loader: "js",
		}))
	},
})

// src/entries/inject.ts reads these names. It runs a group once both are loaded, in either order.
const pageWorldConfig = (group, used) => ({
	...shared,
	entryPoints: { [`${INJECT_PAGES_DIR}/${group}`]: path.join(PAGE_WORLD_DIR, `${group}.ts`) },
	format: "iife",
	globalName: "__btrInjectPage",
	write: false,
	metafile: true,
	logLevel: "warning",
	banner: { js: `(globalThis.__btrInjectCode??={})[${JSON.stringify(group)}]=()=>{"use strict";` },
	footer: { js: `return __btrInjectPage};globalThis.__btrInjectArrived?.()` },
	plugins: [
		shareInject(used),
		{
			name: "write",
			setup: (build) => build.onEnd((result) => !result.errors.length && writeClassic(result)),
		},
	],
})

/** Builds inject.js, then the page world groups against it, then inject.js again with only what they use. */
const buildInject = async ({ pageWorldGroups }) => {
	injectGraph.used = null
	await esbuild.build(injectConfig)

	const used = new Set()
	await Promise.all(pageWorldGroups.map((group) => esbuild.build(pageWorldConfig(group, used))))

	injectGraph.used = used
	await esbuild.build(injectConfig)
}

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`

/** What --summary and the budgets measure: [name, bytes, budget or undefined]. */
const measured = () => {
	const rows = ["main.js", "inject.js", "background.js"].map((file) => [
		`js/${file}`,
		graph.sizes[file]?.bytes ?? 0,
		BUDGETS[file],
	])

	// Dev CSS isn't minified, so only release builds measure it.
	if (!dev && Object.keys(cssSizes).length) {
		const sum = (files) => files.reduce((total, file) => total + (cssSizes[file] ?? 0), 0)
		rows.push(
			["base css", sum(BASE_CSS.default), CSS_BUDGETS.base],
			["all css", sum(Object.keys(cssSizes)), CSS_BUDGETS.total],
		)
	}

	return rows
}

const writeSummary = () => {
	const lines = [
		`### ${target} build sizes`,
		"",
		"| | size | budget |",
		"| --- | ---: | ---: |",
		...measured().map(
			([name, bytes, budget]) => `| ${name} | ${kb(bytes)} | ${budget ? kb(budget) : ""} |`,
		),
		"",
	]
	const file = process.env.GITHUB_STEP_SUMMARY

	if (file) {
		fs.appendFileSync(file, lines.join("\n") + "\n")
	} else {
		console.log(lines.join("\n"))
	}
}

/** Fails a release build, and warns in a dev one, when a script every tab runs grows past its budget. */
const checkBudgets = () => {
	const over = measured()
		.filter(([, bytes, budget]) => budget && bytes > budget)
		.map(([name, bytes, budget]) => `${name} is ${kb(bytes)}, over its ${kb(budget)} budget`)

	if (over.length && !dev) {
		throw new Error(`${over.join("\n")}\nnode dev/build.js --report lists what each file holds`)
	}

	for (const line of over) {
		console.warn(`warning: ${line}`)
	}
}

const REPORT_ROWS = 25

const printReport = () => {
	const files = Object.keys(graph.sizes)
		.filter((file) => file.endsWith(".js"))
		.toSorted((a, b) => (BUDGETS[b] ? 1 : 0) - (BUDGETS[a] ? 1 : 0) || a.localeCompare(b))

	for (const file of files) {
		const { bytes, inputs } = graph.sizes[file]
		const budget = BUDGETS[file] ? ` of ${kb(BUDGETS[file])}` : ""
		console.log(`\n${file}: ${kb(bytes)}${budget}`)

		const shown = BUDGETS[file] ? Infinity : REPORT_ROWS
		const rows = inputs.filter(([, size]) => size > 0).toSorted((a, b) => b[1] - a[1])
		let promoted = 0

		for (const [input, size] of rows.slice(0, shown)) {
			const shared = file === "main.js" && graph.promoted.has(moduleId(path.join(ROOT, input)))
			promoted += shared ? size : 0
			console.log(`  ${kb(size).padStart(9)} ${shared ? "*" : " "} ${slash(input)}`)
		}

		if (rows.length > shown) {
			console.log(`  ... and ${rows.length - shown} more`)
		}

		if (promoted) {
			console.log(`  * ${kb(promoted)} of page code here as more than one script uses it`)
		}
	}
}

/** Moves the release maps out of the package into MAPS, with sources named from the repository root. */
const moveMaps = () => {
	const js = path.join(OUT, "js")
	let count = 0

	for (const file of fs.readdirSync(js, { recursive: true }).map(String)) {
		if (!file.endsWith(".map")) {
			continue
		}

		const from = path.join(js, file)
		const map = JSON.parse(fs.readFileSync(from, "utf8"))
		map.sources = map.sources.map((source) =>
			slash(path.relative(ROOT, path.resolve(path.dirname(from), source))),
		)

		const to = path.join(MAPS, "js", file)
		fs.mkdirSync(path.dirname(to), { recursive: true })
		fs.writeFileSync(to, JSON.stringify(map))
		fs.rmSync(from)
		count++
	}

	for (const file of fs.readdirSync(OUT, { recursive: true }).map(String)) {
		if (
			file.endsWith(".map") ||
			(file.endsWith(".js") &&
				/\/[/*][#@] sourceMappingURL=/.test(fs.readFileSync(path.join(OUT, file), "utf8")))
		) {
			throw new Error(`${file}: a source map would ship in the package`)
		}
	}

	console.log(`${count} source maps in ${slash(path.relative(ROOT, MAPS))}/ (not packaged)`)
}

// A watch build holds this while it runs, so no other build wipes the folder the browser has loaded.
const LOCK = `${OUT}.watch-lock`

const lockHolder = () => {
	let pid

	try {
		pid = Number(fs.readFileSync(LOCK, "utf8"))
	} catch {
		return null
	}

	if (!pid || pid === process.pid) {
		return null
	}

	try {
		process.kill(pid, 0)
		return pid
	} catch (err) {
		return err.code === "EPERM" ? pid : null
	}
}

const takeLock = () => {
	fs.writeFileSync(LOCK, String(process.pid))

	process.on("exit", () => {
		if (lockHolder() === null) {
			fs.rmSync(LOCK, { force: true })
		}
	})

	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
		process.on(signal, () => process.exit(0))
	}
}

const ASSET_SOURCES = [...ASSETS, "manifest.json", "src/runtime/pages.json", "src/runtime/baseCss.json"]

/** CSS, res/ and manifest edits are copied over in watch mode, so they need no restart. */
const watchAssets = (refresh) => {
	let timer = null

	for (const source of ASSET_SOURCES) {
		const full = path.join(ROOT, source)

		if (fs.existsSync(full)) {
			fs.watch(full, { recursive: fs.statSync(full).isDirectory() }, () => {
				clearTimeout(timer)
				timer = setTimeout(refresh, 100)
			})
		}
	}
}

const run = async () => {
	const holder = lockHolder()

	if (holder) {
		throw new Error(
			`a watch build (pid ${holder}) is using ${path.relative(ROOT, OUT)}/; stop it, or build with --out=<another folder>`,
		)
	}

	if (watch) {
		takeLock()
	}

	fs.rmSync(OUT, { recursive: true, force: true })
	if (!dev) {
		if (path.relative(MAPS, ROOT).split(path.sep)[0] !== ".." || MAPS === OUT) {
			throw new Error(`--maps=${MAPS} would delete the repository or the build`)
		}

		fs.rmSync(MAPS, { recursive: true, force: true })
	}
	fs.mkdirSync(path.join(OUT, "js"), { recursive: true })

	const classicConfig = (names, define) => ({
		...shared,
		define: { ...shared.define, ...define },
		entryPoints: names.map(entry),
		format: "iife",
		metafile: true,
		plugins: [
			{
				name: "sizes",
				setup(build) {
					build.onEnd((result) => result.metafile && recordSizes(result.metafile))
				},
			},
		],
	})

	const classic = [classicConfig(CLASSIC, {}), classicConfig(["background"], { __BACKGROUND__: "true" })]

	let layout

	if (watch) {
		for (const config of classic) {
			await (await esbuild.context(config)).watch()
		}

		// The content builds depend on each other's layout, so any change runs them all again. Edits
		// that land during a run make one more run, not one each.
		let building = false
		let again = false
		let firstDone
		const first = new Promise((resolve) => (firstDone = resolve))

		const buildAll = async () => {
			if (building) {
				again = true
				return
			}

			building = true

			do {
				again = false

				try {
					layout = await buildContent()
					await buildInject(layout)
					// Page groups can change, and with them the manifest's entries.
					writeManifest(layout)
					checkBudgets()
				} catch (err) {
					console.error(err)
				}
			} while (again)

			building = false
			firstDone()
		}

		const rebuild = {
			name: "rebuild-content",
			setup(build) {
				build.onEnd((result) => {
					if (!result.errors.length) {
						void buildAll()
					}
				})
			},
		}

		// Writes nothing: it watches every file main.js, inject.js and the page code are made of.
		const { groups, pageWorldGroups } = await readPageGroups()
		const watcher = await esbuild.context({
			...shared,
			entryPoints: [
				entry("main"),
				entry("inject"),
				...groups.map((group) => path.join(GROUPS_DIR, `${group}.ts`)),
				...pageWorldGroups.map((group) => path.join(PAGE_WORLD_DIR, `${group}.ts`)),
			],
			outdir: path.join(OUT, ".watch"),
			format: "esm",
			splitting: true,
			write: false,
			logLevel: "silent",
			plugins: [rebuild],
		})
		// watch() makes the first build itself.
		await watcher.watch()
		await first

		watchAssets(() => {
			try {
				copyAssets()
				writeManifest(layout)
				console.log("copied css, res and the manifest")
			} catch (err) {
				console.error(err)
			}
		})
	} else {
		const content = async () => {
			const built = await buildContent()
			await buildInject(built)
			return built
		}

		;[layout] = await Promise.all([content(), ...classic.map((config) => esbuild.build(config))])
	}

	copyAssets()
	writeManifest(layout)
	writeLicenses()
	if (report) {
		printReport()
	}

	checkBudgets()

	if (args.includes("--summary")) {
		writeSummary()
	}

	if (!dev) {
		moveMaps()
		checkNoDevCode()
	}

	console.log(`built ${path.relative(ROOT, OUT)}/ (${target}${dev ? ", dev" : ""})`)
}

// Markers of code that must sit behind __DEV__.
const DEV_ONLY = [
	"127.0.0.1:8787",
	"startDevBridge",
	"__btrAssetCache",
	"__btrScene",
	"btrWhatsNew",
	"devWhatsNew",
	"btrRateLimit",
	"dev-test.roblox.com",
]

const checkNoDevCode = () => {
	const found = []

	for (const file of fs.readdirSync(path.join(OUT, "js"), { recursive: true })) {
		if (!file.endsWith(".js")) {
			continue
		}

		const code = fs.readFileSync(path.join(OUT, "js", file), "utf8")

		for (const marker of DEV_ONLY) {
			if (code.includes(marker)) {
				found.push(`${file}: ${marker}`)
			}
		}
	}

	if (found.length) {
		throw new Error(`Dev only code in a release build:\n${found.join("\n")}`)
	}
}

run().catch((err) => {
	console.error(err)
	process.exit(1)
})
