import { closestTo } from "@/dom/query"
import type { InjectedTable } from "@/pageWorld/functions"
import { onSet, hijackFunction } from "@/pageWorld/hooks"
import { reactHook } from "@/pageWorld/react"
import { fields, isElement, str, type PageFn, type ReactElement } from "@/pageWorld/types"
import { logCaught, own, ownerOf, shapeChanged } from "@/pageWorld/shape"
import { isList } from "@/platform/pageInput"
import { isFunction, typed } from "@/util/unknown"

// The dashboard is built with Turbopack. The store and the docs still use webpack.

type Jsx = (type: unknown, props: object) => ReactElement

/** What the webpack hook found in the site's modules. */
interface CreateObjects {
	jsx?: unknown
	Mui: { MenuItem?: unknown; Button?: unknown }
}

type ModuleHandler = (exports: Record<string, unknown>, factory: PageFn) => void

let webpackObjects: CreateObjects | null = null

/** The webpack hook's finds. It is installed first, as an eager hook. */
const requireObjects = (): CreateObjects => {
	if (!webpackObjects) {
		throw new TypeError("webpackHook has not run")
	}

	return webpackObjects
}

/** The site's own jsx, or React's createElement where only that was found. Check canBuild first. */
const jsxOf = (objects: CreateObjects): Jsx =>
	isFunction(objects.jsx) ? (objects.jsx as Jsx) : (type, props) => reactHook.createElement(type, props)

/** Whether the site's jsx and a Mui component were found in its modules. */
const canBuild = (objects: CreateObjects, component: unknown) =>
	(isFunction(objects.jsx) || !!reactHook.React) && !!component

/** Whether this is the Mui component of that name. Only its render function's text tells them apart. */
const isMui = (value: unknown, name: string) => {
	const render = fields(value)?.["render"]
	return isFunction(render) && String(render).includes(`name:"${name}"`)
}

interface CreationMenuProps {
	itemType?: unknown
	updateItem?: unknown
	creation?: unknown
}

type ExtraLinks = { group: string; items: Array<[title: string, href: string]> }

/** Links Roblox's creation menus lack, by item type, and the group of the menu they go to the top of. */
const EXTRA_LINKS: Record<string, (creation: Record<string, unknown>) => ExtraLinks> = {
	Game: ({ universeId, assetId }) => {
		const experience = `/dashboard/creations/experiences/${String(universeId)}`
		return {
			group: "experience",
			items: [
				["Configure Experience", `${experience}/overview`],
				["Configure Start Place", `${experience}/places/${String(assetId)}/configure`],
			],
		}
	},
	CatalogAsset: ({ assetId }) => ({
		group: "actions",
		items: [
			["View on Roblox", `https://www.roblox.com/catalog/${String(assetId)}/`],
			["Configure Asset", `/dashboard/creations/catalog/${String(assetId)}/configure`],
		],
	}),
}

interface VersionProps {
	version?: unknown
}

/**
 * Calls fn with every value Turbopack's ES modules export, until the returned function is called.
 * A module passes its exports to its context's s() as [name, 0, value] or [name, getter].
 */
export const onTurbopackExport = (fn: (value: unknown) => void): (() => void) => {
	const read = (list: unknown) => {
		if (!Array.isArray(list)) {
			return
		}

		for (let i = 0; i < list.length; i++) {
			const next: unknown = list[i + 1]

			if (typeof list[i] !== "string") {
				continue
			}

			if (next === 0) {
				fn(list[i + 2])
				i += 2
			} else if (isFunction(next)) {
				fn(next())
				i++
			}
		}
	}

	const hook = (args: unknown[]) => {
		const context = fields(args[0])
		const define = context?.["s"]
		const lists: unknown[] = []

		if (context && isFunction(define)) {
			context["s"] = function (this: unknown, ...given: unknown[]) {
				lists.push(given[0])
				return define.apply(this, given)
			}
		}

		// Getters only work once the module has run.
		return () => {
			try {
				lists.forEach(read)
			} catch (ex) {
				logCaught(ex, "webpackHook")
			}
		}
	}

	reactHook.moduleHook = hook
	return () => void (reactHook.moduleHook = null)
}

export const createFunctions = {
	webpackHook: () => {
		const objects: CreateObjects = { Mui: {} }

		const webpackHook = {
			processedModules: new WeakSet<object>(),
			moduleHandlers: typed<ModuleHandler[]>([]),
			objects,

			onModule(fn: ModuleHandler) {
				this.moduleHandlers.push(own(fn))
			},

			init() {
				onSet(window, "webpackChunk_N_E", (value) => {
					if (!Array.isArray(value)) {
						return
					}

					const chunks: unknown[] = value

					// A chunk is [chunk ids, { module id: factory }, runtime?].
					const addChunk = (chunk: unknown) => {
						const modules = Array.isArray(chunk) ? fields(chunk[1]) : undefined

						if (!modules) {
							shapeChanged("webpackHook", "webpack chunk")
							return
						}

						for (const id of Object.keys(modules)) {
							hijackFunction(modules, id, (target, thisArg, args) => {
								const result = target.apply(thisArg, args)

								try {
									const module = fields(fields(args[0])?.["exports"])

									if (module && !this.processedModules.has(module)) {
										this.processedModules.add(module)

										for (const fn of this.moduleHandlers) {
											try {
												fn(module, target)
											} catch (ex) {
												logCaught(ex, ownerOf(fn))
											}
										}
									}
								} catch (ex) {
									console.error(ex)
								}

								return result
							})
						}
					}

					const override = (pushfn: PageFn) =>
						new Proxy(pushfn, {
							apply: (target, thisArg: unknown, args: unknown[]) => {
								for (const chunk of args) {
									try {
										addChunk(chunk)
									} catch (ex) {
										console.error(ex)
									}
								}

								return target.apply(thisArg, args)
							},
						})

					let pushoverride = override(chunks.push)

					Object.defineProperty(chunks, "push", {
						enumerable: false,
						configurable: true,
						set(fn: PageFn) {
							pushoverride = override(fn)
						},
						get() {
							return pushoverride
						},
					})

					for (const chunk of chunks) {
						try {
							addChunk(chunk)
						} catch (ex) {
							console.error(ex)
						}
					}
				})
			},
		}

		webpackHook.onModule((exports, target) => {
			if ("jsx" in exports && "jsxs" in exports) {
				hijackFunction(exports, "jsx", reactHook.onCreateElement.bind(reactHook))
				hijackFunction(exports, "jsxs", reactHook.onCreateElement.bind(reactHook))
				objects.jsx = exports["jsx"]
			} else if ("useState" in exports && "useCallback" in exports) {
				reactHook.onReact(exports)
			}

			const moduleCode = target.toString()

			if (moduleCode.includes(`name:"MenuItem"`)) {
				objects.Mui.MenuItem = Object.values(exports)[0]
			} else if (moduleCode.includes(`name:"Button"`)) {
				objects.Mui.Button = Object.values(exports)[0]
			}
		})

		const stop = onTurbopackExport((value) => {
			if (isMui(value, "MuiMenuItem")) {
				objects.Mui.MenuItem = value
			} else if (isMui(value, "MuiButton")) {
				objects.Mui.Button = value
			}

			if (objects.Mui.MenuItem && objects.Mui.Button) {
				stop()
			}
		})

		webpackObjects = objects

		webpackHook.init()
	},
	createAssetOptions: () => {
		const objects = requireObjects()

		const Link = (url: string, entry: ReactElement) =>
			jsxOf(objects)("a", {
				href: url,
				style: { all: "unset", display: "contents" },
				className: "btr-next-anchor",
				children: entry,
				key: entry.key,
			})

		const MenuItem = (children: string) => jsxOf(objects)(objects.Mui.MenuItem, { children })

		document.addEventListener("click", (ev) => {
			const anchor = closestTo(ev.target, "a")

			if (anchor?.classList.contains("btr-next-anchor")) {
				if (!ev.shiftKey && !ev.ctrlKey && window.next?.router) {
					ev.preventDefault()
					window.next?.router.push(anchor.href)
				}
			}
		})

		const addLinks = (menu: ReactElement, props: CreationMenuProps) => {
			const creation = fields(props.creation)
			const links = creation && EXTRA_LINKS[String(props.itemType)]?.(creation)

			if (!links) {
				return
			}

			const item = reactHook.queryElement(menu, (x) => "itemKey" in x.props && "title" in x.props, 12)
			const group = reactHook.queryElement(menu, (x) => x.key === links.group, 12)
			const items =
				group && reactHook.queryElement(group, (x) => x !== group && isList(x.props.children), 4)

			if (!item || !items) {
				shapeChanged("createAssetOptions", "creation menu")
				return
			}

			items.props.children = [
				...links.items.map(([title, href]) =>
					reactHook.createElement(item.type, {
						key: `btr-${title}`,
						itemKey: `btr-${title}`,
						title,
						href,
					}),
				),
				...[items.props.children].flat(),
			]
		}

		reactHook.hijackConstructor<CreationMenuProps>(
			(props) => props.itemType && "updateItem" in props,
			(target, thisArg, args) => {
				const result = target.apply(thisArg, args)

				if (isElement(result)) {
					try {
						addLinks(result, args[0])
					} catch (ex) {
						logCaught(ex, "createAssetOptions")
					}
				}

				return result
			},
		)

		reactHook.hijackConstructor<{ menuItems?: unknown; setMenuOpen?: unknown }>(
			(props) => props.menuItems && props.setMenuOpen,
			(target, thisArg, args) => {
				const result = target.apply(thisArg, args)
				const top = isElement(result) ? result.props.children : undefined
				const parent = Array.isArray(top) ? top[1] : undefined
				const children = isElement(parent) ? [parent.props.children].flat(10).filter((x) => x) : []
				const assetDetail = children.find((x) => isElement(x) && x.key === "open-asset-detail")

				// Other menus share the props.
				if (!isElement(parent) || !isElement(assetDetail)) {
					return result
				}

				if (!canBuild(objects, objects.Mui.MenuItem)) {
					shapeChanged("createAssetOptions", "store asset menu")
					return result
				}

				try {
					parent.props.children = children
					const assetId = assetDetail.props["assetId"]

					const index = children.findIndex((x) => isElement(x) && x.key === "copy-asset-id")
					if (index !== -1) {
						children.splice(index, 1)
					}

					children.splice(
						children.indexOf(assetDetail) + 1,
						0,
						Link(
							`/dashboard/creations/store/${String(assetId)}/configure`,
							MenuItem("Configure Asset"),
						),
					)
				} catch (ex) {
					logCaught(ex, "createAssetOptions")
				}

				return result
			},
		)
	},
	createDownloadVersion: () => {
		const objects = requireObjects()

		reactHook.hijackConstructor<VersionProps>(
			(props) => "version" in props,
			(target, thisArg, args) => {
				const result = target.apply(thisArg, args)

				if (!isElement(result) || !str(result.props["data-testid"])?.startsWith("version-history")) {
					return result
				}

				const children = result.props.children
				// The fourth child is the row's right side.
				const right = Array.isArray(children) ? children[3] : undefined
				const version = fields(args[0].version)

				if (!isElement(right) || !version || !canBuild(objects, objects.Mui.Button)) {
					shapeChanged("createDownloadVersion", "version-history row")
					return result
				}

				try {
					const jsx = jsxOf(objects)
					const current = right.props.children
					const rightChildren = Array.isArray(current) ? current : [current]
					right.props.children = rightChildren

					rightChildren.unshift(
						jsx(objects.Mui.Button, {
							className: "btr-download-version",
							btrVersion: version["assetVersionNumber"],
							btrAssetId: version["assetId"],
							size: "small",
							color: "secondary",
							style: {
								"margin-right": rightChildren[0] ? "5px" : "",
							},
							children: [
								jsx("span", {
									className: "btr-mui-circular-progress-root",
									style: {
										width: "20px",
										height: "20px",
										position: "absolute",
										left: "7px",
										display: "none",
									},
									children: jsx("svg", {
										className: "btr-mui-circular-progress-svg",
										focusable: false,
										viewBox: "22 22 44 44",
										children: jsx("circle", {
											className: "btr-mui-circular-progress",
											"stroke-width": 3.6,
											fill: "none",
											cx: 44,
											cy: 44,
											r: 20.2,
										}),
									}),
								}),
								jsx("svg", {
									className: "MuiSvgIcon-root btr-download-icon",
									focusable: false,
									viewBox: "0 0 24 24",
									style: {
										height: "19px",
										"margin-right": "5px",
										fill: "currentcolor",
									},
									children: jsx("path", {
										d: "M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z",
									}),
								}),
								" ",
								"Download",
							],
						}),
					)
				} catch (ex) {
					logCaught(ex, "createDownloadVersion")
				}

				return result
			},
		)
	},
} satisfies InjectedTable
