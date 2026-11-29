"use strict"

// Builds the extension into dist/. Pass --dev for the bridge-enabled build,
// --watch to rebuild on change, --target=chrome for the MV3 manifest.

const esbuild = require("esbuild")
const fs = require("node:fs")
const path = require("node:path")

const ROOT = path.join(__dirname, "..")
const BRIDGE_ORIGIN = "http://127.0.0.1:8787/*"

const args = process.argv.slice(2)
const dev = args.includes("--dev")
const watch = args.includes("--watch")
const target = (args.find((arg) => arg.startsWith("--target=")) || "--target=firefox").split("=")[1]

// Both targets used to write to dist/, so building one after the other left
// dist/ holding whichever ran last. Packaging does exactly that, and the loser
// was whatever the developer had loaded in their browser.
const OUT = path.join(ROOT, (args.find((arg) => arg.startsWith("--out=")) || "--out=dist").split("=")[1])

// main is the content script proper, one classic script with the code of every
// page in it, which the browser runs the moment the document starts: imported
// as a module it came a few hundred milliseconds later in Firefox, after Roblox
// had painted. content runs just before it and decides whether it may. What
// main only imports when it is needed (three.js, the activity log, ...) is
// built apart as modules, which use main's copy of the code they share with it.
const CLASSIC = ["background", "content", "inject"]
const ASSETS = ["css", "res"]
// The oldest browsers the manifests install on, which the code is built for.
const FIREFOX_MIN = 140
const CHROME_MIN = 125

// Where the optional features go, under js/.
const LAZY_DIR = "lazy"

const SRC = path.join(ROOT, "src")
const entry = (name) => path.join(SRC, "entries", `${name}.ts`)

const copyAssets = () => {
	for (const dir of ASSETS) {
		const from = path.join(ROOT, dir)
		if (fs.existsSync(from)) {
			fs.cpSync(from, path.join(OUT, dir), { recursive: true })
		}
	}
}

// One manifest.json in the repo root holds everything the two targets agree
// on. The MV2/MV3 differences live here, and the version comes from
// package.json, so a release is a single bump.
const TARGETS = {
	firefox: {
		manifest_version: 2,
		apply(manifest, shared) {
			manifest.browser_action = { default_title: shared.action_title, default_icon: shared.icons }
			// data_collection_permissions landed in 140 on desktop and 142 on
			// android, and AMO warns when the floor predates the keys in the
			// manifest. 128 was the previous esr and went end of life in
			// September 2025, so nothing is lost by moving up to where the
			// manifest is actually understood.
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
			// MV2 has no host_permissions: hosts go in permissions.
			manifest.permissions = [...shared.host_permissions, ...shared.permissions]
			manifest.web_accessible_resources = shared.web_accessible_resources
		},
	},

	chrome: {
		manifest_version: 3,
		apply(manifest, shared) {
			// The oldest chrome with everything the extension uses: anchor
			// positioning (125) on the profile, light-dark() (123) and nesting
			// (120) in the stylesheets, Promise.withResolvers (119) in the code.
			manifest.minimum_chrome_version = String(CHROME_MIN)
			manifest.incognito = "split"
			manifest.action = { default_title: shared.action_title, default_icon: shared.icons }
			// declarativeNetRequest answers the settings request at document_start
			// and sets the user agent of server lookups (src/core/netRules.ts).
			// Alarms run the activity checks: chrome stops an idle service worker,
			// and its timers with it, while the Firefox background page never stops.
			manifest.permissions = ["declarativeNetRequestWithHostAccess", "alarms", ...shared.permissions]
			manifest.host_permissions = shared.host_permissions
			// The content script reaches the optional features through dynamic
			// imports, and chrome only resolves those for web accessible
			// resources: without this the import fails as
			// chrome-extension://invalid. Firefox needs no such entry, and its MV2
			// list cannot be scoped to a site, so the scripts are exposed here
			// only, and only to roblox.
			manifest.web_accessible_resources = [
				{
					resources: [...shared.web_accessible_resources, `/js/${LAZY_DIR}/*`],
					matches: ["*://*.roblox.com/*"],
				},
			]
		},
	},
}

// The pages and their stylesheets, shared with src/core/page.ts.
const PAGES = JSON.parse(fs.readFileSync(path.join(ROOT, "src/core/pages.json"), "utf8"))
const BASE_CSS = JSON.parse(fs.readFileSync(path.join(ROOT, "src/core/baseCss.json"), "utf8"))
const DEFAULT_HOSTS = ["www.roblox.com", "web.roblox.com"]

/**
 * Has the browser put our stylesheets in, before the page first paints, rather
 * than content.js adding them once main.js has loaded, when Roblox had already
 * drawn what they hide: the base ones on every page, and each page's own on
 * the paths in pages.json. page.ts leaves those alone.
 */
const addStylesheets = (manifest) => {
	for (const entry of manifest.content_scripts) {
		if (entry.world === "MAIN") {
			continue
		}

		const host = entry.matches.every((match) => match.includes("create.roblox.com"))
			? "create.roblox.com"
			: "default"

		entry.css = [...new Set([...(entry.css ?? []), ...BASE_CSS[host].map((file) => `css/${file}`)])]
	}

	for (const page of Object.values(PAGES)) {
		if (!page.paths || !page.css.length) {
			continue
		}

		const hosts = page.domainMatches ?? DEFAULT_HOSTS

		manifest.content_scripts.push({
			matches: hosts.flatMap((host) => page.paths.map((pattern) => `*://${host}${pattern}`)),
			...(page.excludePaths && {
				exclude_matches: hosts.flatMap((host) =>
					page.excludePaths.map((pattern) => `*://${host}${pattern}`),
				),
			}),
			css: page.css.map((file) => `css/${file}`),
			run_at: "document_start",
			all_frames: true,
		})
	}
}

const writeManifest = () => {
	const shared = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"))
	const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"))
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

	// AMO rejects the submission outright past these, and it does so after a
	// tag is already pushed, so the build refuses first.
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
		addStylesheets(manifest)
	}

	if (dev) {
		const hosts = target === "chrome" ? "host_permissions" : "permissions"

		manifest.name = "ReBTRoblox DEV"
		manifest.short_name = "ReBTRoblox_DEV"

		// Only the MV2 build talks to the bridge, so only it needs to reach it.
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
	// The oldest browser each manifest installs on: there is no point emitting
	// syntax for one it refuses.
	target: target === "chrome" ? `chrome${CHROME_MIN}` : `firefox${FIREFOX_MIN}`,
	// Dev builds are minified too, with sourcemaps in separate files rather than
	// inlined. An unminified eager bundle was roughly seven times the size, which
	// delayed the content script past the point where Roblox has already rendered,
	// so page hooks registered too late to catch anything.
	sourcemap: dev ? "linked" : false,
	minify: true,
	legalComments: "none",
	logLevel: "info",
	alias: { "@": path.join(ROOT, "src") },
	// __DEV__ is folded at build time so esbuild can drop dev-only branches and the
	// modules they import. IS_DEV_MODE is read from the manifest at runtime and can
	// never be eliminated, so it alone would ship the dev bridge in production.
	define: {
		"process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production"),
		__DEV__: JSON.stringify(dev),
		__MV3__: JSON.stringify(target === "chrome"),
		// Release builds have the manifest put the stylesheets in, before the
		// first paint. Dev builds add them from script, which reloads them.
		__MANIFEST_CSS__: JSON.stringify(!dev),
	},
}

/** A module's name between the two builds: its path under src/, or null for anything else. */
const moduleId = (file) => {
	const relative = path.relative(SRC, file)

	return relative.startsWith("..") || path.isAbsolute(relative) || !/\.tsx?$/.test(relative)
		? null
		: relative.split(path.sep).join("/")
}

const lazyFile = (id) => `js/${LAZY_DIR}/${id.replace(/\.tsx?$/, "")}.js`

const LAZY_IMPORT = /import\("btr-lazy:([^"]+)"\)/g

/**
 * What the two builds learn from each other: the modules main.js has (and
 * which of those it runs from the start), the modules it imports on demand,
 * and which of its modules those use (null until that build has run, when
 * every module is offered).
 */
const graph = {
	startup: new Set(),
	eager: new Set(),
	lazy: new Set(),
	used: null,
}

const sameSet = (a, b) => a?.size === b?.size && [...a].every((item) => b.has(item))

/**
 * The main.js build. Each module of ours in it that an optional feature uses
 * puts itself in a registry as it runs, for that feature to use rather than
 * having a copy of its own, which would keep its own settings, watchers and
 * state. Only those, as a module in the registry keeps all its exports. A
 * dynamic import of anything but a page's code stays a dynamic import, of the
 * file the other build writes; a page's code is bundled in.
 */
const startupBundle = {
	name: "startup-bundle",
	setup(build) {
		build.onLoad({ filter: /\.tsx?$/ }, (args) => {
			const id = moduleId(args.path)

			if (!id || (graph.used && !graph.used.has(id))) {
				return undefined
			}

			const self = JSON.stringify(`./${path.basename(args.path)}`)
			const contents =
				fs.readFileSync(args.path, "utf8") +
				`\nimport * as __btrSelf from ${self}\n` +
				`;((globalThis as any).__btrModules ??= {})[${JSON.stringify(id)}] = __btrSelf\n`

			return { contents, loader: args.path.endsWith("x") ? "tsx" : "ts" }
		})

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

		build.onStart(() => {
			graph.lazy.clear()
		})

		build.onEnd((result) => {
			if (result.errors.length) {
				return
			}

			for (const file of result.outputFiles) {
				let text = file.text

				if (file.path.endsWith(".js")) {
					text = text.replace(
						LAZY_IMPORT,
						(_, id) => `import(chrome.runtime.getURL(${JSON.stringify(lazyFile(id))}))`,
					)

					if (text.includes("btr-lazy:")) {
						throw new Error(`${path.basename(file.path)}: a dynamic import was left unresolved`)
					}
				}

				fs.mkdirSync(path.dirname(file.path), { recursive: true })
				fs.writeFileSync(file.path, text)
			}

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

			walk(path.relative(ROOT, entry("main")).split(path.sep).join("/"))

			// The other build would make a second copy of it, with its own state.
			const both = [...graph.lazy].filter((id) => graph.startup.has(id))

			if (both.length) {
				throw new Error(
					`main.js has ${both.join(", ")} already, so import it statically rather than with import()`,
				)
			}
		})
	},
}

/**
 * The optional features' build. A module main.js has is not bundled again
 * but read from the registry. One main.js only runs once a page's code needs
 * it would not be there yet, so the build refuses that.
 */
const shareStartup = {
	name: "share-startup",
	setup(build) {
		let used = new Set()

		build.onStart(() => {
			used = new Set()
		})

		build.onEnd((result) => {
			if (!result.errors.length) {
				graph.used = used
			}
		})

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

			if (resolved.errors.length || !id || !graph.startup.has(id)) {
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

			used.add(id)
			return { path: id, namespace: "btr-shared" }
		})

		build.onLoad({ filter: /.*/, namespace: "btr-shared" }, (args) => ({
			contents: `module.exports = globalThis.__btrModules[${JSON.stringify(args.path)}]`,
			loader: "js",
		}))
	},
}

const startupConfig = {
	...shared,
	entryPoints: [entry("main")],
	format: "iife",
	write: false,
	metafile: true,
	// content.js decides whether main.js runs: on a document it shouldn't
	// touch, or one already set up, it leaves this unset. The directive comes
	// first, as esbuild's own is no longer one inside the check, and main.js
	// was strict as a module.
	banner: { js: '"use strict";if(globalThis.__btrStart){' },
	footer: { js: "}" },
	plugins: [startupBundle],
}

const lazyConfig = () => ({
	...shared,
	entryPoints: Object.fromEntries(
		[...graph.lazy].map((id) => [lazyFile(id).slice("js/".length, -".js".length), path.join(SRC, id)]),
	),
	format: "esm",
	splitting: true,
	chunkNames: `${LAZY_DIR}/chunk-[hash]`,
	plugins: [shareStartup],
})

const run = async () => {
	fs.rmSync(OUT, { recursive: true, force: true })
	fs.mkdirSync(path.join(OUT, "js"), { recursive: true })

	const classic = { ...shared, entryPoints: CLASSIC.map(entry), format: "iife" }

	if (watch) {
		await (await esbuild.context(classic)).watch()

		// The two builds depend on each other: the optional features on what
		// main.js has, and main.js's registry on what they use. Each one that
		// ends brings the other up to date if that changed, one at a time.
		let startup = null
		let lazy = null
		let lazyIds = ""
		let registered = null
		let queue = Promise.resolve()

		const serially = (task) => {
			queue = queue.then(task).catch((err) => console.error(err))
		}

		const afterLazy = {
			name: "after-lazy",
			setup(build) {
				build.onEnd((result) => {
					if (!result.errors.length && graph.used && !sameSet(graph.used, registered)) {
						serially(() => startup.rebuild().catch(() => {}))
					}
				})
			},
		}

		const afterStartup = {
			name: "after-startup",
			setup(build) {
				build.onStart(() => {
					registered = graph.used && new Set(graph.used)
				})
				build.onEnd((result) => {
					if (result.errors.length) {
						return
					}

					serially(async () => {
						const ids = [...graph.lazy].toSorted().join()

						// Another set of optional features: a build of its own.
						if (lazy && ids !== lazyIds) {
							await lazy.dispose()
							lazy = null
						}

						if (lazy) {
							await lazy.rebuild().catch(() => {})
							return
						}

						lazyIds = ids
						const config = lazyConfig()
						lazy = await esbuild.context({ ...config, plugins: [...config.plugins, afterLazy] })
						await lazy.rebuild().catch(() => {})
						await lazy.watch()
					})
				})
			},
		}

		startup = await esbuild.context({
			...startupConfig,
			plugins: [...startupConfig.plugins, afterStartup],
		})
		await startup.watch()
	} else {
		await Promise.all([
			esbuild.build(classic),
			(async () => {
				await esbuild.build(startupConfig)
				await esbuild.build(lazyConfig())
				// Again, with only what the optional features turned out to use.
				await esbuild.build(startupConfig)
			})(),
		])
	}

	copyAssets()
	writeManifest()

	if (!dev) {
		checkNoDevCode()
	}

	console.log(`built ${path.relative(ROOT, OUT)}/ (${target}${dev ? ", dev" : ""})`)
}

// Things only a dev build may contain: the bridge and the handles it pokes at.
// They sit behind __DEV__, which drops them from a release; this fails the
// build if a change ever lets one through anyway.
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
