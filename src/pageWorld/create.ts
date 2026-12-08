import type { InjectedTable } from "@/pageWorld/functions"
import { onSet, hijackFunction } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import { isElement, str, type PageFn, type ReactElement } from "@/pageWorld/types"

// create.roblox.com is a Next app, reached through its webpack chunks.

type Jsx = (type: unknown, props: object) => ReactElement

/** What the webpack hook found in the site's modules. */
interface CreateObjects {
	jsx?: unknown
	React?: unknown
	Mui: { MenuItem?: unknown; Button?: unknown; Divider?: unknown }
}

type ModuleHandler = (module: object, factory: PageFn) => void

let webpackObjects: CreateObjects | null = null

/** The webpack hook's finds. It is installed first, as an eager hook. */
const requireObjects = (): CreateObjects => {
	if (!webpackObjects) {
		throw new TypeError("webpackHook has not run")
	}

	return webpackObjects
}

/** The site's own jsx, which throws like a missing function would until its module loads. */
const jsxOf = (objects: CreateObjects): Jsx => objects.jsx as Jsx

interface CreationMenuProps {
	itemType?: unknown
	updateItem?: unknown
	creation: { assetId: unknown; universeId: unknown }
}

interface VersionProps {
	version: { assetVersionNumber: unknown; assetId: unknown }
}

export const createFunctions = {
	webpackHook: () => {
		const objects: CreateObjects = { Mui: {} }

		const webpackHook = {
			processedModules: new WeakSet<object>(),
			moduleHandlers: [] as ModuleHandler[],
			objects,

			onModule(fn: ModuleHandler) {
				this.moduleHandlers.push(fn)
			},

			init() {
				onSet(window, "webpackChunk_N_E", (value) => {
					if (!Array.isArray(value)) {
						return
					}

					const chunks: unknown[] = value
					const addChunk = (chunk: object) => {
						for (const id of Object.keys(chunk)) {
							hijackFunction(chunk, id, (target, thisArg, args) => {
								const result = target.apply(thisArg, args)

								try {
									const module: unknown = (args[0] as { exports: unknown }).exports
									if (
										typeof module === "object" &&
										!this.processedModules.has(module as object)
									) {
										this.processedModules.add(module as object)

										for (const fn of this.moduleHandlers) {
											try {
												fn(module as object, target)
											} catch (ex) {
												console.error(ex)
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
										addChunk((chunk as unknown[])[1] as object)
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
						const modules: unknown = Array.isArray(chunk) ? chunk[1] : null

						try {
							addChunk(modules as object)
						} catch (ex) {
							console.error(ex)
						}
					}
				})
			},
		}

		webpackHook.onModule((module, target) => {
			const exports = module as Record<string, unknown>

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
			const anchor =
				(ev.target as HTMLElement).nodeName === "A"
					? ev.target
					: (ev.target as HTMLElement).closest("a")

			if ((anchor as HTMLElement | null)?.classList.contains("btr-next-anchor")) {
				if (!ev.shiftKey && !ev.ctrlKey && window.next?.router) {
					ev.preventDefault()
					window.next?.router.push((anchor as HTMLAnchorElement).href)
				}
			}
		})

		reactHook.hijackConstructor<CreationMenuProps>(
			(props) => props.itemType && props.updateItem,
			(target, thisArg, args) => {
				const result = target.apply(thisArg, args)

				try {
					if (isElement(result) && result.props["data-testid"] === "experience-options-menu") {
						// A missing entry throws and is logged.
						const children = [result.props.children].flat(10).filter((x) => x) as ReactElement[]
						result.props.children = children
						const { creation } = args[0]

						if (args[0].itemType === "Game") {
							let index = children.findIndex(
								(x) =>
									x?.props?.["onClick"] &&
									reactHook.queryElement(
										x,
										(x) => x?.props?.["itemKey"] === "Action.CopyURL",
									),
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

							index = children.findIndex(
								(x) => x?.props["itemKey"] === "Action.CopyStartPlaceID",
							)
							// Hidden rather than removed, as the menu's styling needs it in the DOM.
							if (index !== -1) {
								;(children[index] as ReactElement).props["style"] = { display: "none" }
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
								`https://www.roblox.com/games/${String(creation.assetId)}/`,
							)

							replaceWithLink(
								"Action.ConfigureLocalization",
								`/dashboard/creations/experiences/${String(creation.universeId)}/localization`,
							)

							index = children.findIndex((x) => x?.key === "Action.ViewRealTimeStats")
							const stats = children[index]

							if (stats) {
								delete stats.props["onClick"]

								children[index] = Link(
									`/dashboard/creations/experiences/${String(creation.universeId)}/analytics/performance`,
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
								`/dashboard/creations/experiences/${String(creation.universeId)}/badges/create`,
							)

							index = children.findIndex((x) => x?.key === "Action.OpenExperienceDetails")
							children.splice(
								index + 1,
								0,
								Link(
									`/dashboard/creations/experiences/${String(creation.universeId)}/overview`,
									MenuItem("Configure Experience"),
								),
								Link(
									`/dashboard/creations/experiences/${String(creation.universeId)}/places/${String(creation.assetId)}/configure`,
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
									`https://www.roblox.com/catalog/${String(creation.assetId)}/`,
									MenuItem("View on Roblox"),
								),
								Link(
									`/dashboard/creations/catalog/${String(creation.assetId)}/configure`,
									MenuItem("Configure Asset"),
								),
							)

							index = children.findIndex((x) => x?.props?.["itemKey"] === "Action.Analytics")
							const analytics = children[index]

							if (analytics) {
								delete analytics.props["onClick"]

								children[index] = Link(
									`/dashboard/creations/catalog/${String(creation.assetId)}/analytics`,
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
					}
				} catch (ex) {
					console.error(ex)
				}

				return result
			},
		)

		reactHook.hijackConstructor<{ menuItems?: unknown; setMenuOpen?: unknown }>(
			(props) => props.menuItems && props.setMenuOpen,
			(target, thisArg, args) => {
				const result = target.apply(thisArg, args)

				try {
					const parent = (
						(result as ReactElement | null)?.props.children as unknown[] | undefined
					)?.[1]

					if (isElement(parent)) {
						const children = [parent.props.children].flat(10).filter((x) => x) as ReactElement[]
						parent.props.children = children

						const assetDetail = children.find((x) => x?.key === "open-asset-detail")
						if (assetDetail) {
							const assetId = assetDetail.props["assetId"]

							const index = children.findIndex((x) => x?.key === "copy-asset-id")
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
						}
					}
				} catch (ex) {
					console.error(ex)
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

				try {
					if (
						isElement(result) &&
						str(result.props["data-testid"])?.startsWith("version-history")
					) {
						const jsx = jsxOf(objects)
						const version = args[0].version
						// The fourth child is the row's right side, an element.
						const right = (result.props.children as ReactElement[])[3] as ReactElement

						if (!Array.isArray(right.props.children)) {
							right.props.children = [right.props.children]
						}

						const rightChildren = right.props.children as unknown[]

						rightChildren.unshift(
							jsx(objects.Mui.Button, {
								className: "btr-download-version",
								btrVersion: version.assetVersionNumber,
								btrAssetId: version.assetId,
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
					}
				} catch (ex) {
					console.error(ex)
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
