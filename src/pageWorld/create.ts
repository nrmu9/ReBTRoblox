import { closestTo } from "@/dom/query"
import type { InjectedTable } from "@/pageWorld/functions"
import { onSet, hijackFunction } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import { fields, isElement, str, type PageFn, type ReactElement } from "@/pageWorld/types"
import { logCaught, own, ownerOf, shapeChanged } from "@/pageWorld/shape"
import { isFunction } from "@/util/unknown"

// create.roblox.com is a Next app, reached through its webpack chunks.

type Jsx = (type: unknown, props: object) => ReactElement

/** What the webpack hook found in the site's modules. */
interface CreateObjects {
	jsx?: unknown
	React?: unknown
	Mui: { MenuItem?: unknown; Button?: unknown; Divider?: unknown }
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

/** The site's own jsx. Check canBuild first. */
const jsxOf = (objects: CreateObjects): Jsx => objects.jsx as Jsx

/** Whether the site's jsx and a Mui component were found in its modules. */
const canBuild = (objects: CreateObjects, component: unknown) => isFunction(objects.jsx) && !!component

interface CreationMenuProps {
	itemType?: unknown
	updateItem?: unknown
	creation?: unknown
}

interface VersionProps {
	version?: unknown
}

export const createFunctions = {
	webpackHook: () => {
		const objects: CreateObjects = { Mui: {} }

		const webpackHook = {
			processedModules: new WeakSet<object>(),
			moduleHandlers: [] as ModuleHandler[],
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

					let pushoverride = override(chunks.push as PageFn)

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
				objects.React = exports
			}

			const moduleCode = target.toString()

			if (moduleCode.includes(`name:"MenuItem"`)) {
				objects.Mui.MenuItem = Object.values(exports)[0]
			} else if (moduleCode.includes(`name:"Button"`)) {
				objects.Mui.Button = Object.values(exports)[0]
			} else if (moduleCode.includes(`name:"Divider"`)) {
				objects.Mui.Divider = Object.values(exports)[0]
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

		reactHook.hijackConstructor<CreationMenuProps>(
			(props) => props.itemType && props.updateItem,
			(target, thisArg, args) => {
				const result = target.apply(thisArg, args)

				if (!isElement(result) || result.props["data-testid"] !== "experience-options-menu") {
					return result
				}

				const children = [result.props.children].flat(10).filter((x) => x)
				const creation = fields(args[0].creation)

				if (!children.every(isElement) || !creation || !canBuild(objects, objects.Mui.MenuItem)) {
					shapeChanged("createAssetOptions", "experience-options-menu")
					return result
				}

				try {
					result.props.children = children

					if (args[0].itemType === "Game") {
						let index = children.findIndex(
							(x) =>
								x?.props?.["onClick"] &&
								reactHook.queryElement(x, (x) => x?.props?.["itemKey"] === "Action.CopyURL"),
						)
						if (index !== -1) {
							children.splice(index, 1)
						}

						index = children.findIndex((x) => x?.key === "Action.OpenInNewTab")
						if (index !== -1) {
							children.splice(index, 1)
						}

						index = children.findIndex((x) => x?.key === "Action.CopyURL")
						if (index !== -1) {
							children.splice(index, 1)
						}

						index = children.findIndex((x) => x?.key === "Action.CopyUniverseID")
						if (index !== -1) {
							children.splice(index, 1)
						}

						const startPlace = children.find(
							(x) => x?.props["itemKey"] === "Action.CopyStartPlaceID",
						)
						// Hidden rather than removed, as the menu's styling needs it in the DOM.
						if (startPlace) {
							startPlace.props["style"] = { display: "none" }
						}

						const replaceWithLink = (key: string, url: string) => {
							const at = children.findIndex((x) => x?.key === key)
							const entry = children[at]

							if (entry) {
								delete entry.props["onClick"]
								children[at] = Link(url, entry)
							}

							return at
						}

						replaceWithLink(
							"Action.OpenExperienceDetails",
							`https://www.roblox.com/games/${String(creation["assetId"])}/`,
						)

						replaceWithLink(
							"Action.ConfigureLocalization",
							`/dashboard/creations/experiences/${String(creation["universeId"])}/localization`,
						)

						index = children.findIndex((x) => x?.key === "Action.ViewRealTimeStats")
						const stats = children[index]

						if (stats) {
							delete stats.props["onClick"]

							children[index] = Link(
								`/dashboard/creations/experiences/${String(creation["universeId"])}/analytics/performance`,
								stats,
							)

							// A copy, as the menu's styling needs one.
							children.splice(index + 1, 0, {
								...stats,
								key: undefined,
								props: {
									...stats.props,
									children: null,
									style: { display: "none" },
								},
							})
						}

						replaceWithLink(
							"Action.CreateBadge",
							`/dashboard/creations/experiences/${String(creation["universeId"])}/badges/create`,
						)

						index = children.findIndex((x) => x?.key === "Action.OpenExperienceDetails")
						children.splice(
							index + 1,
							0,
							Link(
								`/dashboard/creations/experiences/${String(creation["universeId"])}/overview`,
								MenuItem("Configure Experience"),
							),
							Link(
								`/dashboard/creations/experiences/${String(creation["universeId"])}/places/${String(creation["assetId"])}/configure`,
								MenuItem("Configure Start Place"),
							),
						)
					} else if (args[0].itemType === "CatalogAsset") {
						let index = children.findIndex((x) => x?.key === "Action.OpenInNewTab")
						if (index !== -1) {
							children.splice(index, 1)
						}

						children.splice(
							0,
							0,
							Link(
								`https://www.roblox.com/catalog/${String(creation["assetId"])}/`,
								MenuItem("View on Roblox"),
							),
							Link(
								`/dashboard/creations/catalog/${String(creation["assetId"])}/configure`,
								MenuItem("Configure Asset"),
							),
						)

						index = children.findIndex((x) => x?.props?.["itemKey"] === "Action.Analytics")
						const analytics = children[index]

						if (analytics) {
							delete analytics.props["onClick"]

							children[index] = Link(
								`/dashboard/creations/catalog/${String(creation["assetId"])}/analytics`,
								analytics,
							)
						}

						index = children.findIndex((x) => x?.key === "Action.CopyURL")
						if (index !== -1) {
							children.splice(index, 1)
						}

						index = children.findIndex((x) => x?.props.children === "Copy Asset ID")
						if (index !== -1) {
							children.splice(index, 1)
						}

						index = children.findIndex((x) => x?.props.children === "Copy Asset URI")
						if (index !== -1) {
							children.splice(index, 1)
						}
					}
				} catch (ex) {
					logCaught(ex, "createAssetOptions")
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
	marketplacePageChanged: () => {
		hijackFunction(history, "pushState", (target, thisArg, args) => {
			const result = target.apply(thisArg, args)
			contentScript.send("stateChange")
			return result
		})

		hijackFunction(history, "replaceState", (target, thisArg, args) => {
			const result = target.apply(thisArg, args)
			contentScript.send("stateChange")
			return result
		})
	},
} satisfies InjectedTable
