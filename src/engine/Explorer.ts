import { IS_DEV_MODE } from "@/platform/env"
import { trapScroll } from "@/dom/util"
import { html } from "@/dom/html"
import { btrLocalStorage } from "@/platform/localStorage"
import { delay, must, stringToBuffer } from "@/util"
import { assertNever } from "@/util/never"
import { loadOptionalFeature } from "@/engine/loadFeature"
import { SourceViewer } from "@/engine/sourceViewer"
import { ApiDump } from "@/engine/ApiDump"
import { classIcon, isDarkTheme } from "@/engine/classIcons"
import { filterMatches } from "@/engine/explorerFilter"
import { luauPath } from "@/engine/explorerPath"
import { AssetCache } from "@/engine/AssetCache"
import { BrickColor } from "@/engine/Constants"
import { ByteReader } from "@/engine/Parser/ByteReader"
import {
	ContentSource,
	contentUri,
	isContent,
	RBXInstance,
	type RBXColorKey,
	type RBXFont,
	type RBXNumberKey,
	type RBXPhysicalProperties,
} from "@/engine/Parser/ModelParser"
import { isRecord } from "@/platform/pageInput"
import { on } from "@/dom/events"
import { menu, menuItem, type Menu } from "@/ui/menu"
import { onEscape } from "@/ui/layers"
import { findAll, req } from "@/dom/query"

/** A row of the tree: the model's root, or one of its instances. */
interface TreeNode {
	children: TreeItem[]
	numDescendants: number
	width?: number
	parent?: TreeNode
}

interface TreeItem extends TreeNode {
	inst: RBXInstance
	parent: TreeNode
}

const isTreeItem = (node: TreeNode): node is TreeItem => "inst" in node

interface Walk {
	stack: number[]
	current: TreeNode
	index: number
}

interface Model extends TreeNode {
	id: number
	didLoad: boolean
	isRoot: true
	title: string
	maxWidth?: number
	calculatedWidths?: boolean
	doingStuff?: boolean
	widthCalc?: Walk
}

interface View {
	query: string
	model: Model | null
	matches: Set<TreeNode>
	visible: Set<TreeNode>
	open: Set<TreeNode>
	numOpenDescendants: Map<TreeNode, number>
	maxOpenWidth: Map<TreeNode, TreeNode>
	running?: Walk & { words: string[] }
	doingStuff?: boolean
}

interface Line {
	elem: HTMLElement
	btn: HTMLElement
	icon: HTMLElement
	nameLabel: HTMLElement
	item: TreeItem | null | undefined
	/** Which icon is shown, so it's only set when that changes. */
	iconKey?: string
}

interface SourceTab {
	inst: RBXInstance
	propName: string
	btn: HTMLElement
}

/** A property as shown: the parser's, or an attribute read here. */
interface ShownProperty {
	type: string
	value: unknown
}

interface PropertyGroup {
	Name: string
	Order: number
	Properties: ([string] | [string, ShownProperty])[]
}

// A property's value is read by its type. These check it has that type's shape.

const isNumber = (value: unknown): value is number => typeof value === "number"

const numbersOf = (value: unknown): number[] => (Array.isArray(value) && value.every(isNumber) ? value : [])

/** Rect2D, UDim2 and Ray: two lists of numbers. */
const listsOf = (value: unknown): number[][] => (Array.isArray(value) ? value.map(numbersOf) : [])

const keysOf = <T>(value: unknown, isKey: (key: unknown) => key is T): T[] =>
	Array.isArray(value) && value.every(isKey) ? value : []

const isNumberKey = (key: unknown): key is Pick<RBXNumberKey, "Time" | "Value"> =>
	isRecord(key) && isNumber(key["Time"]) && isNumber(key["Value"])

const isColorKey = (key: unknown): key is Pick<RBXColorKey, "Time"> & { Value: number[] } =>
	isRecord(key) && isNumber(key["Time"]) && Array.isArray(key["Value"]) && key["Value"].every(isNumber)

/** An enum attribute: its enum's name and the item's value. */
const isEnumItem = (value: unknown): value is [string, number] => {
	if (!Array.isArray(value) || value.length !== 2) {
		return false
	}

	const [enumType, enumValue]: unknown[] = value
	return typeof enumType === "string" && isNumber(enumValue)
}

const isFont = (value: unknown): value is Pick<RBXFont, "Family" | "Weight" | "Style"> =>
	isRecord(value) &&
	typeof value["Family"] === "string" &&
	isNumber(value["Weight"]) &&
	isNumber(value["Style"])

const PhysicalFields = [
	"Density",
	"Friction",
	"Elasticity",
	"FrictionWeight",
	"ElasticityWeight",
	"AcousticAbsorption",
] as const satisfies readonly (keyof RBXPhysicalProperties)[]

// NaN keeps every relational check on a missing width false.
const widthOf = (node: TreeNode) => node.width ?? NaN

export const Explorer = (() => {
	const GroupOrders = ["Appearance", "Data", "Transform", "Pivot", "Behavior", "Collision", "Part"]

	const RenamedProperties: Record<string, string> = {
		Color3uint8: "Color",
		formFactorRaw: "FormFactor",
		Health_XML: "Health",
		xmlRead_MaxDistance_3: "MaxDistance",
		shape: "Shape",
		size: "Size",
		formFactor: "FormFactor",
		archivable: "Archivable",
		style: "Style",
		MeshID: "MeshId",
		MaterialVariantSerialized: "MaterialVariant",
		DefinesCapabilities: "Sandboxed",
	}

	const fixNum = (v: number) => {
		return Math.round(v * 1e3) / 1e3
	}
	const fixNums = (arr: number[]) => arr.map((x) => fixNum(x))

	const sortPropertyGroups = (a: PropertyGroup, b: PropertyGroup) =>
		a.Order === b.Order ? (a.Name < b.Name ? -1 : 1) : a.Order - b.Order
	const sortChildren = (a: TreeItem, b: TreeItem) => {
		const ao = ApiDump.getExplorerOrder(a.inst.ClassName)
		const bo = ApiDump.getExplorerOrder(b.inst.ClassName)
		return ao !== bo ? ao - bo : a.inst.Name < b.inst.Name ? -1 : 1
	}

	const SCRIPT_CLASSES = new Set(["Script", "LocalScript", "ModuleScript"])
	let rowCounter = 0

	// Rows are redrawn every frame, so attributes are only written when they change.
	const setAttr = (element: HTMLElement, name: string, value: string) => {
		if (element.getAttribute(name) !== value) {
			element.setAttribute(name, value)
		}
	}

	const widthCalcCanvas = document.createElement("canvas")
	const ctx = must(widthCalcCanvas.getContext("2d"), "canvas context")
	ctx.font = `400 13px "Builder Sans", "Source Sans Pro", Arial, Helvetica, sans-serif`

	const getLineWidth = (text: string, depth: number) => {
		return ctx.measureText(text).width + 52 + depth * 20
	}

	return class {
		models: Model[] = []
		selection: TreeItem[] = []

		sourceViewerTabs: SourceTab[] = []
		selectedSourceViewerTab: SourceTab | null = null
		sourceViewerModal: HTMLElement | null = null
		sourceViewerLoadPromise: Promise<void> | null = null
		stopSourceViewerEscape: (() => void) | null = null
		originalParent: ParentNode | null = null

		modelCounter = 0
		lineHeight = 24
		active = false
		raf: number | null = null
		pendingWork = false
		readonly sizeObserver = new ResizeObserver(() => this.invalidate())

		currentFilter = ""
		lines: Line[] = []

		filterView: View = {
			query: "",
			model: null,
			matches: new Set(),
			visible: new Set(),
			open: new Set(),
			numOpenDescendants: new Map(),
			maxOpenWidth: new Map(),
		}

		// Never filtered, so its query, matches and visible stay empty.
		defaultView: View = {
			query: "",
			model: null,
			matches: new Set(),
			visible: new Set(),
			numOpenDescendants: new Map(),
			maxOpenWidth: new Map(),
			open: new Set(),
		}

		activeView: View = this.defaultView
		selectedModel: Model | null = null

		loadingText = "Loading"

		readonly element: HTMLElement
		readonly dropdown: HTMLElement
		readonly innerList: HTMLElement
		readonly listElement: HTMLElement
		readonly listStatus: HTMLElement
		readonly filterInput: HTMLInputElement
		readonly filterClear: HTMLButtonElement

		constructor() {
			const element = (this.element = html` <div class="btr-explorer-parent">
					<div class="btr-explorer">
						<div class="btr-explorer-header">
							Explorer
							<button
								type="button"
								class="btr-explorer-models"
								aria-haspopup="menu"
								aria-expanded="false"
								style="display:none"
							>
								<span data-bind="label"></span>
								<svg
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"
								>
									<path d="M6 9l6 6 6-6"></path>
								</svg>
							</button>
						</div>
						<div class="btr-explorer-filter">
							<input
								class="btr-explorer-filter-input"
								type="text"
								placeholder="Filter model"
								title="Words match names and classes. is:BasePart also matches classes that inherit from it. classname:Script matches one class exactly."
							/>
							<button
								type="button"
								class="btr-explorer-filter-clear"
								aria-label="Clear filter"
								title="Clear filter"
								hidden
							>
								<svg
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									aria-hidden="true"
								>
									<path d="M7 7l10 10M17 7L7 17"></path>
								</svg>
							</button>
						</div>
						<div
							class="btr-explorer-list"
							style="display:none"
							tabindex="0"
							role="tree"
							aria-label="Explorer"
						>
							<div class="btr-explorer-inner-list"></div>
							<div class="btr-explorer-list-status" style="display:none"></div>
						</div>
						<div class="btr-explorer-loading" style="text-align:center;margin-top:12px;">
							${this.loadingText}
						</div>
					</div>
					<div class="btr-properties">
						<div class="btr-properties-header"></div>
						<div class="btr-properties-container"></div>
					</div>
				</div>
				"`)

			trapScroll(element)
			this.dropdown = req(this.element, ".btr-explorer-models")
			this.innerList = req(this.element, ".btr-explorer-inner-list")
			this.listStatus = req(this.element, ".btr-explorer-list-status")
			this.listElement = req(this.element, ".btr-explorer-list")

			on(this.listElement, "click", () => {
				this.select([])
			})

			on(this.listElement, "keydown", (ev: KeyboardEvent) => this.onListKey(ev))
			on(this.listElement, "scroll", () => this.invalidate())
			this.sizeObserver.observe(this.listElement)

			on(element, "click", (ev: Event) => {
				ev.stopPropagation()
			})

			const filterInput = (this.filterInput = req(element, "input.btr-explorer-filter-input"))

			on(filterInput, "input", () => {
				this.setFilter(filterInput.value)
			})

			this.filterClear = req(element, "button.btr-explorer-filter-clear")
			on(this.filterClear, "click", () => {
				this.setFilter("")
				filterInput.focus()
			})

			let modelMenu: Menu | null = null

			on(this.dropdown, "click", (ev: Event) => {
				ev.stopPropagation()

				if (modelMenu) {
					modelMenu.close()
					return
				}

				const items = this.models.map((model) => {
					const item = menuItem({
						label: model.title,
						role: "menuitemcheckbox",
						onSelect: () => {
							this.selectModel(model)
							modelMenu?.close()
						},
					})
					item.setAttribute("aria-checked", String(model === this.selectedModel))
					return item
				})

				modelMenu = menu(this.dropdown, items, {
					label: "Models",
					className: "btr-explorer-model-menu",
					onClose: () => {
						modelMenu = null
					},
				})
			})

			this.select([])
		}

		getRootElement() {
			return this.sourceViewerModal || this.element
		}

		setLoadingText(newText: string) {
			this.loadingText = newText
			req(this.element, ".btr-explorer-loading").textContent = newText
		}

		closeSourceViewer() {
			const list0 = req(this.element, ".btr-explorer-list")
			const list1 = req(this.element, ".btr-properties-list")

			const top0 = list0.scrollTop
			const top1 = list1.scrollTop

			if (this.originalParent && document.body.contains(this.originalParent)) {
				this.originalParent.append(this.element)
			} else {
				this.element.remove()
			}

			list0.scrollTop = top0
			list1.scrollTop = top1

			this.originalParent = null
			this.selectedSourceViewerTab = null

			this.sourceViewerTabs.splice(0, this.sourceViewerTabs.length)

			this.sourceViewerModal?.remove()
			this.sourceViewerModal = null
			this.stopSourceViewerEscape?.()
			this.stopSourceViewerEscape = null

			document.body.style.overflow = ""

			req(this.element, ".btr-properties").classList.remove("keepopen")
		}

		async openSourceViewer(inst: RBXInstance, propName: string) {
			if (!this.sourceViewerLoadPromise) {
				this.sourceViewerLoadPromise = loadOptionalFeature("sourceViewer").then(async () => {
					await delay(16) // wait for styles to load in
				})
			}

			await this.sourceViewerLoadPromise

			let modal = this.sourceViewerModal

			if (!modal) {
				const created =
					(modal =
					this.sourceViewerModal =
						html`
				<div class=btr-sourceviewer-modal>
					<div class=btr-sourceviewer-container>
						<div class=btr-sourceviewer-header>
							<button type=button class=btr-sourceviewer-copy-button aria-label="Copy script" title="Copy script"><svg viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round aria-hidden=true><rect x=9 y=9 width=11 height=11 rx=2></rect><path d="M5 15V6a2 2 0 0 1 2-2h9"></path></svg><svg class=btr-sourceviewer-copied-icon viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=2.5 stroke-linecap=round stroke-linejoin=round aria-hidden=true><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg></button><button type=button class=btr-sourceviewer-settings-button aria-label="Viewer settings" aria-expanded=false><svg viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=2 stroke-linecap=round aria-hidden=true><path d="M4 7h9M17 7h3M4 17h3M11 17h9"></path><circle cx=15 cy=7 r=2></circle><circle cx=9 cy=17 r=2></circle></svg></button>
							<div class=btr-sourceviewer-settings>
								<div class=btr-sourceviewer-setting-label>Tab Width</div><div class=btr-sourceviewer-setting-value><input data-sv-setting=tabwidth type=number></input></div>
								<div class=btr-sourceviewer-setting-label>Text Wrapping</div><div class=btr-sourceviewer-setting-value><input data-sv-setting=wrapping type=checkbox></input></div>
								<div class=btr-sourceviewer-setting-label>Show Whitespace</div><div class=btr-sourceviewer-setting-value><input data-sv-setting=whitespace type=checkbox></input></div>
							</div>
						</div>
						<div class=btr-sourceviewer-content>
						</div>
						<div class=btr-sourceviewer-explorer>
						</div>
					</div>
				</div>`)

				on(created, "mousedown", (ev: Event) => {
					ev.preventDefault()
					ev.stopImmediatePropagation()

					this.closeSourceViewer()
				})
				on(created, "click", (ev: Event) => {
					ev.stopImmediatePropagation()
				})

				on(req(created, ".btr-sourceviewer-container"), "mousedown", (ev: Event) => {
					ev.stopImmediatePropagation()
				})

				const copyButton = req(created, ".btr-sourceviewer-copy-button")
				let copied: ReturnType<typeof setTimeout> | undefined
				on(copyButton, "click", async (ev: Event) => {
					ev.preventDefault()
					ev.stopImmediatePropagation()

					const tab = this.selectedSourceViewerTab
					const source = tab?.inst.Properties[tab.propName]?.value
					const ok = await navigator.clipboard
						.writeText(typeof source === "string" ? source : "")
						.then(() => true)
						.catch(() => false)

					clearTimeout(copied)
					copyButton.classList.toggle("copied", ok)
					copyButton.setAttribute("aria-label", ok ? "Copied" : "Couldn't copy")
					copyButton.title = ok ? "Copied" : "Couldn't copy"
					copied = setTimeout(() => {
						copyButton.classList.remove("copied")
						copyButton.setAttribute("aria-label", "Copy script")
						copyButton.title = "Copy script"
					}, 1500)
				})

				const settingsButton = req(created, ".btr-sourceviewer-settings-button")
				on(settingsButton, "click", (ev: Event) => {
					ev.preventDefault()
					ev.stopImmediatePropagation()

					const open = settingsButton.classList.toggle("active")
					settingsButton.setAttribute("aria-expanded", String(open))
				})

				const svSettings: Record<string, unknown> = {
					tabwidth: 4,
					wrapping: true,
					whitespace: true,
				}

				try {
					const data = btrLocalStorage.getItem("svSettings")

					if (data && typeof data === "object") {
						for (const [key, value] of Object.entries(data)) {
							if (key in svSettings && typeof value === typeof svSettings[key]) {
								svSettings[key] = value
							}
						}
					}
				} catch (ex) {
					console.error(ex)
				}

				const update = (_setting?: string) => {
					btrLocalStorage.setItem("svSettings", svSettings)

					req(created, ".btr-sourceviewer-content").style = `
					--sv-tabwidth:${svSettings["tabwidth"]};
					${svSettings["wrapping"] ? "" : "--sv-wrapping:pre;"}
					${svSettings["whitespace"] ? "" : "--sv-whitespace:none;"};`
				}

				for (const setting of Object.keys(svSettings)) {
					update(setting)
				}

				for (const input of findAll(created, ".btr-sourceviewer-setting-value input")) {
					const setting = input.dataset["svSetting"] ?? ""

					if (input.type === "checkbox") {
						input.checked = Boolean(svSettings[setting])

						on(input, "change", () => {
							svSettings[setting] = input.checked
							update(setting)
						})
					} else {
						input.value = String(svSettings[setting])

						on(input, "change", () => {
							svSettings[setting] = input.value
							update(setting)
						})
					}
				}

				this.stopSourceViewerEscape = onEscape(() => {
					if (settingsButton.classList.contains("active")) {
						settingsButton.click()
						return
					}

					this.closeSourceViewer()
					this.listElement.focus({ preventScroll: true })
				})

				trapScroll(created)
				document.body.append(created)
				document.body.style.overflow = "hidden"

				req(this.element, ".btr-properties").classList.add("keepopen")

				const list0 = req(this.element, ".btr-explorer-list")
				const list1 = req(this.element, ".btr-properties-list")

				const top0 = list0.scrollTop
				const top1 = list1.scrollTop

				this.originalParent = this.element.parentNode
				req(created, ".btr-sourceviewer-explorer").append(this.element)

				list0.scrollTop = top0
				list1.scrollTop = top1
			}

			let tab = this.sourceViewerTabs.find((x) => x.inst === inst && x.propName === propName)

			if (!tab) {
				const btn = html`<div class="btr-sourceviewer-tab" title="${inst.Name}">
					<span class="btr-sourceviewer-tab-name">${inst.Name}</span>
					<button type="button" class="btr-sourceviewer-tab-close" aria-label="Close ${inst.Name}">
						<svg
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2.5"
							stroke-linecap="round"
							aria-hidden="true"
						>
							<path d="M6 6l12 12M18 6L6 18"></path>
						</svg>
					</button>
				</div>`
				req(modal, ".btr-sourceviewer-header").append(btn)

				const created: SourceTab = { inst, propName, btn }

				on(btn, "click", (ev) => {
					ev.stopPropagation()
					ev.preventDefault()

					if (this.selectedSourceViewerTab !== created) {
						void this.openSourceViewer(inst, propName)
					}
				})

				on(req(btn, ".btr-sourceviewer-tab-close"), "click", (ev) => {
					ev.stopPropagation()
					ev.preventDefault()

					const index = this.sourceViewerTabs.indexOf(created)
					this.sourceViewerTabs.splice(index, 1)

					created.btn.remove()

					if (this.selectedSourceViewerTab === created) {
						const nextTab = this.sourceViewerTabs[index] || this.sourceViewerTabs[index - 1]

						if (nextTab) {
							void this.openSourceViewer(nextTab.inst, nextTab.propName)
						} else {
							this.closeSourceViewer()
						}
					}
				})

				tab = created
				this.sourceViewerTabs.push(tab)
			}

			if (this.selectedSourceViewerTab) {
				this.selectedSourceViewerTab.btn.classList.remove("active")
			}

			tab.btn.classList.add("active")
			this.selectedSourceViewerTab = tab

			const content = req(modal, ".btr-sourceviewer-content")
			content.replaceChildren()

			const source = inst.Properties[propName]?.value
			void SourceViewer.init(content, typeof source === "string" ? source : "")

			req(modal, ".btr-sourceviewer-content").scrollTop = 0
		}

		updateProperties() {
			const properties = req(this.element, ".btr-properties")
			const header = req(properties, ".btr-properties-header")
			const propertyContainer = req(properties, ".btr-properties-container")
			propertyContainer.replaceChildren()

			const selected = this.selection[0]

			if (!selected) {
				header.textContent = "Properties"
				properties.classList.add("closed")
				return
			}

			properties.classList.remove("closed")

			const target = selected.inst
			header.textContent = `Properties - ${target.ClassName} "${target.Name}"`

			const hidden: Record<string, boolean> = {
				AttributesSerialize: true,
				Tags: true,
			}

			if (!target["DefinesCapabilities"]) {
				hidden["Sandboxed"] = true
				hidden["Capabilities"] = true
			}

			// oxlint-disable-next-line eslint/eqeqeq
			if (target["SourceAssetId"] == -1) {
				// intentional == to account for bigints
				hidden["SourceAssetId"] = true
			}

			if ("TopSurface" in target.Properties) {
				const sides = ["Back", "Bottom", "Front", "Left", "Right", "Top"]
				let allSmooth = false

				for (const side of sides) {
					const valueEntry = target.Properties[`${side}Surface`]
					const value = valueEntry?.value ?? 0

					hidden[`${side}SurfaceInput`] = true
					hidden[`${side}ParamA`] = true
					hidden[`${side}ParamB`] = true

					if (value !== 0) {
						allSmooth = true

						if (value === 7 || value === 8) {
							const inputValue = target.Properties[`${side}SurfaceInput`]?.value ?? 0

							if (inputValue === 12) {
								hidden[`${side}SurfaceInput`] = false
								hidden[`${side}ParamB`] = false
							} else if (inputValue === 13) {
								hidden[`${side}SurfaceInput`] = false
								hidden[`${side}ParamA`] = false
								hidden[`${side}ParamB`] = false
							}
						}
					}
				}

				if (!allSmooth) {
					for (const side of sides) {
						hidden[`${side}Surface`] = true
					}
				}
			}

			const tagGroup: PropertyGroup = { Name: "Tags", Order: 1001, Properties: [] }
			const attributeGroup: PropertyGroup = { Name: "Attributes", Order: 1002, Properties: [] }
			const groups: Record<string, PropertyGroup> = { Tags: tagGroup, Attributes: attributeGroup }

			for (const [rawName, prop] of Object.entries(target.Properties)) {
				const renamed = RenamedProperties[rawName]

				if (renamed && renamed in target.Properties) {
					continue
				}

				const name = renamed || rawName

				if (hidden[name]) {
					continue
				}

				let group = ApiDump.getPropertyGroup(target.ClassName, name)

				if (group === "Unknown") {
					group = "Data"
				}

				let groupData = groups[group]
				if (!groupData) {
					const order = GroupOrders.indexOf(group)

					groupData = groups[group] = {
						Name: group,
						Order: order === -1 ? 1000 : order,
						Properties: [],
					}
				}

				groupData.Properties.push([name, prop])
			}

			const tags = target.Properties["Tags"]?.value

			if (typeof tags === "string" && tags.length > 0) {
				for (const tag of tags.split("\0")) {
					tagGroup.Properties.push([tag])
				}
			}

			const attributes = target.Properties["AttributesSerialize"]?.value

			if (typeof attributes === "string" && attributes.length > 0) {
				const reader = new ByteReader(stringToBuffer(attributes))

				const numAttributes = reader.UInt32LE()

				outer: for (let i = 0; i < numAttributes; i++) {
					const name = reader.String(reader.UInt32LE())
					const type = reader.UInt8()
					let value: ShownProperty

					switch (type) {
						case 0x02:
							value = { type: "string", value: reader.String(reader.UInt32LE()) }
							break
						case 0x03:
							value = { type: "bool", value: reader.UInt8() !== 0 }
							break
						case 0x04:
							value = { type: "int", value: reader.Int32LE() }
							break
						case 0x05:
							value = { type: "float", value: reader.FloatLE() }
							break
						case 0x06:
							value = { type: "double", value: reader.DoubleLE() }
							break
						case 0x09:
							value = { type: "UDim", value: [reader.FloatLE(), reader.Int32LE()] }
							break
						case 0x0a:
							value = {
								type: "UDim2",
								value: [
									[reader.FloatLE(), reader.Int32LE()],
									[reader.FloatLE(), reader.Int32LE()],
								],
							}
							break
						case 0x0e:
							value = { type: "BrickColor", value: reader.UInt32LE() }
							break
						case 0x0f:
							value = {
								type: "Color3",
								value: [reader.FloatLE(), reader.FloatLE(), reader.FloatLE()],
							}
							break
						case 0x10:
							value = { type: "Vector2", value: [reader.FloatLE(), reader.FloatLE()] }
							break
						case 0x11:
							value = {
								type: "Vector3",
								value: [reader.FloatLE(), reader.FloatLE(), reader.FloatLE()],
							}
							break
						case 0x14: {
							const cframe = [
								reader.FloatLE(),
								reader.FloatLE(),
								reader.FloatLE(),
								1,
								0,
								0,
								0,
								1,
								0,
								0,
								0,
								1,
							]
							value = { type: "CFrame", value: cframe }

							const id = reader.UInt8()

							if (id === 0) {
								for (let i = 3; i < 12; i++) {
									cframe[i] = reader.FloatLE()
								}
							} else {
								const faces: [number, number, number][] = [
									[1, 0, 0],
									[0, 1, 0],
									[0, 0, 1],
									[-1, 0, 0],
									[0, -1, 0],
									[0, 0, -1],
								]
								const right = must(faces[Math.floor((id - 1) / 6)], "cframe face")
								const up = must(faces[(id - 1) % 6], "cframe face")
								const back: [number, number, number] = [
									right[1] * up[2] - up[1] * right[2],
									right[2] * up[0] - up[2] * right[0],
									right[0] * up[1] - up[0] * right[1],
								]

								for (let i = 0; i < 3; i++) {
									cframe[3 + i * 3] = right[i] ?? 0
									cframe[4 + i * 3] = up[i] ?? 0
									cframe[5 + i * 3] = back[i] ?? 0
								}
							}

							break
						}
						case 0x15:
							value = {
								type: "EnumAttribute",
								value: [reader.String(reader.UInt32LE()), reader.UInt32LE()],
							}
							break
						case 0x17: {
							const keys: RBXNumberKey[] = []
							value = { type: "NumberSequence", value: keys }

							const numberSequenceLength = reader.UInt32LE()

							for (let i = 0; i < numberSequenceLength; i++) {
								keys.push({
									Envelope: reader.FloatLE(),
									Time: reader.FloatLE(),
									Value: reader.FloatLE(),
								})
							}
							break
						}
						case 0x19: {
							const keys: (RBXColorKey & { Envelope: number })[] = []
							value = { type: "ColorSequence", value: keys }

							const colorSequenceLength = reader.UInt32LE()

							for (let i = 0; i < colorSequenceLength; i++) {
								keys.push({
									Envelope: reader.FloatLE(),
									Time: reader.FloatLE(),
									Value: [reader.FloatLE(), reader.FloatLE(), reader.FloatLE()],
								})
							}
							break
						}
						case 0x1b:
							value = { type: "NumberRange", value: [reader.FloatLE(), reader.FloatLE()] }
							break
						case 0x1c:
							value = {
								type: "Rect",
								value: [
									[reader.FloatLE(), reader.FloatLE()],
									[reader.FloatLE(), reader.FloatLE()],
								],
							}
							break
						case 0x21:
							value = {
								type: "Font",
								value: {
									Weight: reader.UInt16LE(),
									Style: reader.UInt8(),
									Family: reader.String(reader.UInt32LE()),
									CachedFaceId: reader.String(reader.UInt32LE()),
								},
							}
							break
						default:
							console.warn(`Unknown attribute type '${type}' for ${name}`)
							break outer
					}

					attributeGroup.Properties.push([name, value])
				}
			}

			for (const group of Object.values(groups).toSorted(sortPropertyGroups)) {
				const titleButton = html`<div class="btr-property-group">
					<div class="btr-property-group-more"></div>
					${group.Name}
				</div>`
				const propertiesList = html`<div class="btr-properties-list"></div>`
				propertyContainer.append(titleButton, propertiesList)

				let lastClick = 0

				on(req(titleButton, ".btr-property-group-more"), "click", (ev) => {
					titleButton.classList.toggle("closed")
					ev.stopPropagation()
				})

				on(titleButton, "click", () => {
					if (lastClick && Date.now() - lastClick < 500) {
						lastClick = 0
						titleButton.classList.toggle("closed")
					} else {
						lastClick = Date.now()
					}
				})

				if (group.Name === "Attributes") {
					group.Properties.sort((a, b) => (a[0].toLowerCase() < b[0].toLowerCase() ? -1 : 1))
				} else {
					group.Properties.sort((a, b) => (a[0] < b[0] ? -1 : 1))
				}

				if (group.Properties.length === 0) {
					const cont = html` <div class="btr-property">
						<div class="btr-property-more"></div>
						<div
							class="btr-property-name btr-property-readonly"
							style="grid-column: auto / span 2"
						>
							No ${group.Name.slice(0, -1)} has been added
						</div>
					</div>`

					propertiesList.append(cont)
				}

				if (group.Name === "Tags") {
					for (const [name] of group.Properties) {
						const cont = html` <div class="btr-property">
							<div class="btr-property-more"></div>
							<div class="btr-property-name" title=${name} style="grid-column: auto / span 2">
								${name}
							</div>
						</div>`

						propertiesList.append(cont)
					}

					continue
				}

				for (const [name, prop] of group.Properties) {
					if (!prop) {
						continue
					}

					// The parsers pair each type with one value shape, which the cases below read.
					let value = prop.value
					let type = prop.type

					if (name === "LinkedSource" && !value) {
						continue
					} else if (name === "BrickColor" && type === "int") {
						type = "BrickColor"
					} else if (type === "Content" && contentUri(value)) {
						// Newer uploads use MeshContent and TextureContent instead of MeshId and TextureID.
						type = "string"
						value = contentUri(value)
					}

					const nameItem = html`<div class="btr-property-name" title=${name}>${name}</div>`
					const valueItem = html`<div class="btr-property-value"></div>`

					if (name === "ClassName" || type === "UniqueId") {
						nameItem.classList.add("btr-property-readonly")
						valueItem.classList.add("btr-property-readonly")
					}

					switch (type) {
						case "int64":
						case "int":
							valueItem.textContent = String(value)
							break
						case "float":
						case "double":
							valueItem.textContent = String(isNumber(value) ? fixNum(value) : value)
							break
						case "string":
						case "UniqueId": {
							const input = html<HTMLInputElement>`<input type="text" readonly />`
							const text = String(value)

							const tooLong = text.length > 120
							if (tooLong || text.includes("\n") || name.includes("Source")) {
								input.value = input.title = tooLong ? text.slice(0, 117) + "..." : text

								const more = html<HTMLAnchorElement>`<a class="more" title="View Source"
									>...</a
								>`
								on(more, "click", () => void this.openSourceViewer(target, name))

								valueItem.append(more)
							} else {
								const id = AssetCache.getAssetIdFromUrl(text)
								if (id) {
									const more = html<HTMLAnchorElement>`<a
										class="more"
										href="https://www.roblox.com/library/${id}/Redirect"
										target="_blank"
										>🔗</a
									>`
									more.title = "Go to asset"
									valueItem.append(more)
								}

								input.value = input.title = text
							}

							valueItem.append(input)
							break
						}
						case "bool": {
							const input = html<HTMLInputElement>`<input type="checkbox" />`
							const checked = value === true
							input.checked = checked
							valueItem.append(input)

							on(input, "change", () => (input.checked = checked))
							break
						}
						case "Instance":
							valueItem.textContent = value instanceof RBXInstance ? value.Name : ""
							break
						case "CFrame":
						case "Vector2":
						case "Vector3":
						case "Vector2int16":
						case "Vector3int16":
							valueItem.textContent = fixNums(numbersOf(value)).join(", ")
							break
						case "Color3": {
							const rgb = numbersOf(value).map((x) => Math.round(x * 255))
							valueItem.textContent = `[${rgb.join(", ")}]`
							valueItem.prepend(
								html`<span
									class="btr-color3-preview"
									style="background-color:rgb(${rgb.join(",")})"
								></span>`,
							)
							break
						}
						case "BrickColor": {
							const brick = isNumber(value) ? BrickColor[value] : undefined
							valueItem.textContent = brick?.name || String(value) + " (Unknown BrickColor)"
							if (brick) {
								valueItem.prepend(
									html`<span
										class="btr-color3-preview"
										style="background-color:rgb(${brick.color.join(",")})"
									></span>`,
								)
							}
							break
						}
						case "EnumAttribute": {
							if (!isEnumItem(value)) {
								valueItem.textContent = String(value)
								break
							}

							const [enumType, enumValue] = value
							valueItem.textContent = `${ApiDump.getEnumName(enumType, enumValue) || `Enum.${enumType} ${enumValue}`}`
							break
						}
						case "Enum":
							valueItem.textContent = `${(isNumber(value) && ApiDump.getPropertyEnumName(target.ClassName, name, value)) || value}`
							break
						case "Rect2D":
						case "UDim2":
						case "Ray": {
							const [first = [], second = []] = listsOf(value)
							valueItem.textContent = `{${fixNums(first).join(", ")}}, {${fixNums(second).join(", ")}}`
							break
						}
						case "UDim":
							valueItem.textContent = `${fixNums(numbersOf(value)).join(", ")}`
							break
						case "PhysicalProperties": {
							valueItem.textContent = isRecord(value)
								? fixNums(PhysicalFields.map((field) => Number(value[field] ?? NaN))).join(
										", ",
									)
								: "false"
							break
						}
						case "Font":
							valueItem.textContent = isFont(value)
								? `{ Family = ${value.Family}, Weight = ${ApiDump.getEnumName("FontWeight", value.Weight) ?? value.Weight}, Style = ${ApiDump.getEnumName("FontStyle", value.Style) ?? value.Style} }`
								: String(value)
							break
						case "NumberSequence":
							valueItem.textContent = keysOf(value, isNumberKey)
								.map((x) => `(${fixNums([x.Time, x.Value]).join(", ")})`)
								.join(", ")
							break
						case "NumberRange":
							valueItem.textContent = `${fixNums(numbersOf(value)).join(", ")}`
							break
						case "ColorSequence":
							valueItem.textContent = keysOf(value, isColorKey)
								.map(
									(x) =>
										`(${fixNums([x.Time])[0]}, (${fixNums(x.Value)
											.map((num) => Math.round(num * 255))
											.join(", ")}))`,
								)
								.join(", ")
							break
						case "Axes":
						case "Faces":
							valueItem.textContent = Object.entries(isRecord(value) ? value : {})
								.filter((x) => x[1])
								.map((x) => x[0])
								.join(", ")
							break
						case "Content": {
							if (!isContent(value)) {
								valueItem.textContent = String(value)
								break
							}

							const content = value

							switch (content.SourceType) {
								case ContentSource.Uri:
									valueItem.textContent = content.Uri
									break
								case ContentSource.Object:
									valueItem.textContent = `{${content.Object}}`
									break
								case ContentSource.None:
								case ContentSource.Opaque:
									valueItem.textContent =
										ApiDump.getEnumName("ContentSourceType", content.SourceType) ?? ""
									break
								default:
									assertNever(content, "content")
							}

							break
						}
						case "SecurityCapabilities":
							valueItem.textContent = Object.entries(isRecord(value) ? value : {})
								.filter((x) => x[1])
								.map((x) => x[0])
								.join(" | ")
							break
						default:
							if (IS_DEV_MODE) {
								console.log("Unknown property type", type, name, prop)
							}

							valueItem.textContent = String(value)
					}

					if (!valueItem.title) {
						valueItem.title = valueItem.textContent
					}

					const cont = html` <div class="btr-property">
						<div class="btr-property-more"></div>
					</div>`

					cont.append(nameItem, valueItem)
					propertiesList.append(cont)
				}
			}
		}

		select(items: TreeItem[]) {
			this.selection.splice(0, this.selection.length)

			for (const item of items) {
				this.selection.push(item)
			}

			this.updateProperties()
			this.invalidate()
		}

		setFilter(filter: string) {
			this.filterInput.value = filter // untrimmed, or typing a space would be eaten
			this.currentFilter = filter.trim()
			this.filterClear.hidden = !filter
			this.invalidate()
		}

		/** Escape's first stop while typing in the filter. False when there was nothing to clear. */
		clearFilterOnEscape(): boolean {
			if (document.activeElement !== this.filterInput || !this.filterInput.value) {
				return false
			}

			this.setFilter("")
			return true
		}

		selectModel(model: Model) {
			this.selectedModel = model

			req(this.dropdown, "[data-bind='label']").textContent = model.title

			req(this.element, ".btr-explorer-list").style.display = ""
			req(this.element, ".btr-explorer-loading").style.display = "none"

			this.setFilter("")
			this.select([])
		}

		visibleRows(): TreeItem[] {
			const view = this.activeView
			const rows: TreeItem[] = []
			const walk = (node: TreeNode) => {
				for (const child of node.children) {
					if (this.isItemVisible(child, view)) {
						rows.push(child)

						if (view.open.has(child)) {
							walk(child)
						}
					}
				}
			}

			if (this.selectedModel) {
				walk(this.selectedModel)
			}

			return rows
		}

		/** What a double click or Enter does: a script opens, anything else opens or closes. */
		activate(item: TreeItem) {
			if (SCRIPT_CLASSES.has(item.inst.ClassName)) {
				void this.openSourceViewer(item.inst, "Source")
			} else if (item.children.length) {
				this.setIsItemOpen(item, !this.activeView.open.has(item), this.activeView)
			}
		}

		/** Studio's right-click menu for a row: at the pointer, or under the row from the keyboard. */
		openRowMenu(item: TreeItem, row: HTMLElement, at?: { x: number; y: number }) {
			const names: string[] = []
			for (let node: TreeNode | undefined = item; node && isTreeItem(node); node = node.parent) {
				names.unshift(node.inst.Name)
			}

			const copy = (text: string) => void navigator.clipboard.writeText(text).catch(() => {})
			const items: HTMLButtonElement[] = []

			if (SCRIPT_CLASSES.has(item.inst.ClassName)) {
				items.push(
					menuItem({
						label: "View source",
						onSelect: () => void this.openSourceViewer(item.inst, "Source"),
					}),
				)
			}

			if (item.children.length) {
				items.push(
					menuItem({
						label: "Expand all",
						onSelect: () => this.setBranchOpen(item, true, this.activeView),
					}),
					menuItem({
						label: "Collapse all",
						onSelect: () => this.setBranchOpen(item, false, this.activeView),
					}),
				)
			}

			items.push(
				menuItem({ label: "Copy name", onSelect: () => copy(item.inst.Name) }),
				menuItem({ label: "Copy path", onSelect: () => copy(luauPath(names)) }),
			)

			const shown = menu(row, items, {
				label: item.inst.Name,
				className: "btr-explorer-row-menu",
				align: "start",
				onClose: () => {
					if (!this.sourceViewerModal || !at) {
						this.listElement.focus({ preventScroll: true })
					}
				},
			})

			for (const entry of items) {
				on(entry, "click", () => shown.close())
			}

			if (at) {
				const { offsetWidth: width, offsetHeight: height } = shown.element
				shown.element.style.left = `${Math.max(8, Math.min(at.x, innerWidth - width - 8))}px`
				shown.element.style.top = `${Math.max(8, Math.min(at.y, innerHeight - height - 8))}px`
			} else {
				items[0]?.focus({ preventScroll: true })
			}
		}

		/** Studio's keys: arrows move and open or close, Home and End jump, Enter opens. */
		onListKey(ev: KeyboardEvent) {
			const view = this.activeView
			const rows = this.visibleRows()
			const current = this.selection[0]
			const index = current ? rows.indexOf(current) : -1
			let target: TreeItem | undefined

			// Ctrl+F or / jumps to the filter, as the page's own find has nothing to find in the tree.
			if ((ev.key === "f" && (ev.ctrlKey || ev.metaKey) && !ev.altKey) || ev.key === "/") {
				ev.preventDefault()
				ev.stopPropagation()
				this.filterInput.focus()
				this.filterInput.select()
				return
			}

			// The tree key for opening everything under a row.
			if (ev.key === "*") {
				if (current?.children.length) {
					ev.preventDefault()
					ev.stopPropagation()
					this.setBranchOpen(current, true, view)
				}
				return
			}

			if (ev.key === "ContextMenu" || (ev.key === "F10" && ev.shiftKey)) {
				// The rows follow the selection a frame later. A key pressed sooner needs its row now.
				this.update()
				const line = this.lines.find((entry) => entry.item && entry.item === current)

				if (current && line) {
					ev.preventDefault()
					ev.stopPropagation()
					this.openRowMenu(current, line.btn)
				}
				return
			}

			switch (ev.key) {
				case "ArrowDown":
					target = rows[Math.min(index + 1, rows.length - 1)]
					break
				case "ArrowUp":
					target = rows[Math.max(index - 1, 0)]
					break
				case "Home":
					target = rows[0]
					break
				case "End":
					target = rows.at(-1)
					break
				case "ArrowRight":
					if (current?.children.length) {
						if (view.open.has(current)) {
							target = current.children.find((child) => this.isItemVisible(child, view))
						} else {
							this.setIsItemOpen(current, true, view)
						}
					}
					break
				case "ArrowLeft":
					if (current && current.children.length && view.open.has(current)) {
						this.setIsItemOpen(current, false, view)
					} else if (current && isTreeItem(current.parent)) {
						target = current.parent
					}
					break
				case "Enter":
					if (current) {
						this.activate(current)
					}
					break
				default:
					return
			}

			ev.preventDefault()
			ev.stopPropagation()

			if (target && target !== current) {
				this.select([target])
				this.scrollToRow(this.visibleRows().indexOf(target))
			}
		}

		scrollToRow(index: number) {
			const list = this.listElement
			const top = index * this.lineHeight
			const bottom = top + this.lineHeight

			if (top < list.scrollTop) {
				list.scrollTop = top
			} else if (bottom > list.scrollTop + list.clientHeight - 6) {
				list.scrollTop = bottom - list.clientHeight + 6
			}
		}

		isItemVisible(item: TreeNode, view: View) {
			if (view === this.defaultView) {
				return true
			}

			return view.visible.has(item)
		}

		bubbleItem(item: TreeNode, view: View, canBubble = true) {
			if (!this.isItemVisible(item, view)) {
				return
			}

			let numOpenDescendants = 0
			let maxOpenWidth = item
			let shouldBubble = false

			if (view.open.has(item)) {
				for (const child of item.children) {
					if (this.isItemVisible(child, view)) {
						numOpenDescendants += (view.numOpenDescendants.get(child) ?? 0) + 1

						if (item.width && child.width) {
							const childMaxOpenWidth = view.maxOpenWidth.get(child) ?? child

							if (widthOf(childMaxOpenWidth) > widthOf(maxOpenWidth)) {
								maxOpenWidth = childMaxOpenWidth
							}
						}
					}
				}
			}

			const oldNumOpenDescendants = view.numOpenDescendants.get(item) ?? 0

			if (numOpenDescendants !== oldNumOpenDescendants) {
				view.numOpenDescendants.set(item, numOpenDescendants)
				shouldBubble = true
			}

			if (item.width) {
				const oldMaxOpenWidth = view.maxOpenWidth.get(item) ?? item

				if (oldMaxOpenWidth !== maxOpenWidth) {
					view.maxOpenWidth.set(item, maxOpenWidth)
					shouldBubble = true
				}
			}

			if (canBubble && shouldBubble && item.parent) {
				this.bubbleItem(item.parent, view)
			}
		}

		createItem(children: readonly RBXInstance[], open: boolean): TreeNode {
			const item: TreeNode = {
				numDescendants: 0,
				children: [],
			}

			if (open) {
				this.defaultView.open.add(item)
			}

			for (const childInst of children) {
				const child = Object.assign(this.createItem(childInst.Children, open), {
					inst: childInst,
					parent: item,
				})

				this.bubbleItem(child, this.defaultView, false)

				item.numDescendants += child.numDescendants + 1
				item.children.push(child)
			}

			item.children.sort(sortChildren)

			this.bubbleItem(item, this.defaultView, false)
			return item
		}

		/** Opens or closes an item and everything under it, counting each row once from the bottom up. */
		setBranchOpen(item: TreeNode, open: boolean, view: View) {
			const branch: TreeNode[] = []
			const walk = (node: TreeNode) => {
				for (const child of node.children) {
					if (child.children.length) {
						walk(child)
					}
				}
				branch.push(node)
			}
			walk(item)

			for (const node of branch) {
				if (open) {
					view.open.add(node)
				} else {
					view.open.delete(node)
				}
			}

			for (const node of branch) {
				this.bubbleItem(node, view, node === item)
			}

			this.invalidate()
		}

		setIsItemOpen(item: TreeNode, bool: boolean, view: View) {
			if (view.open.has(item) === !!bool) {
				return
			}

			if (bool) {
				view.open.add(item)
			} else {
				view.open.delete(item)
			}

			this.bubbleItem(item, view)
			this.invalidate()
		}

		addModel(
			title: string,
			modelContents: readonly RBXInstance[] | null | undefined,
			params: { open?: boolean } = {},
		) {
			const modelId = this.modelCounter++

			const didModelLoad = Array.isArray(modelContents)

			const model: Model = Object.assign(this.createItem(modelContents ?? [], params.open ?? true), {
				id: modelId,
				didLoad: didModelLoad,
				isRoot: true as const,
				title,
			})

			this.setIsItemOpen(model, true, this.defaultView)

			this.models.push(model)

			if (this.models.length === 1) {
				this.selectModel(model)
			} else {
				this.dropdown.style.display = ""
			}

			this.invalidate()
		}

		invalidate() {
			if (this.active && this.raf === null) {
				this.raf = requestAnimationFrame(() => {
					this.raf = null

					if (!this.element.isConnected) {
						return
					}

					this.pendingWork = false
					this.update()

					if (this.pendingWork) {
						this.invalidate()
					}
				})
			}
		}

		update() {
			const model = this.selectedModel

			if (!model) {
				this.innerList.style.display = "none"
				this.listStatus.style.display = ""

				this.listStatus.textContent = `No model selected`
				return
			}

			if (!model.didLoad) {
				this.innerList.style.display = "none"
				this.listStatus.style.display = ""

				this.listStatus.textContent = `Failed to load model`
				return
			}

			this.listStatus.style.display = "none"
			this.innerList.style.display = ""

			const visibleHeightPx = this.listElement.clientHeight
			const visibleOffsetPx = this.listElement.scrollTop

			const addedLines = 5

			const visibleStartOffset = Math.max(0, Math.floor(visibleOffsetPx / this.lineHeight) - addedLines)
			const visibleEndOffset =
				visibleStartOffset + Math.ceil(visibleHeightPx / this.lineHeight) + 1 + addedLines

			const numVisibleLines = visibleEndOffset - visibleStartOffset

			if (this.lines.length < numVisibleLines) {
				for (let i = this.lines.length; i < numVisibleLines; i++) {
					const elem = html` <div class="btr-explorer-item-container">
						<div class="btr-explorer-item" role="treeitem" id="btr-explorer-row-${rowCounter++}">
							<div class="btr-explorer-more"></div>
							<div class="btr-explorer-icon"></div>
							<span class="btr-explorer-item-name"></span>
						</div>
					</div>`

					const line: Line = {
						elem: elem,
						btn: req(elem, ".btr-explorer-item"),
						icon: req(elem, ".btr-explorer-icon"),
						nameLabel: req(elem, ".btr-explorer-item-name"),
						item: null,
					}

					let lastClick = 0

					on(line.btn, "click", (ev) => {
						ev.stopPropagation()
						ev.stopImmediatePropagation()
						ev.preventDefault()

						if (line.item) {
							this.select([line.item])
							this.listElement.focus({ preventScroll: true })

							if (Date.now() - lastClick < 500) {
								lastClick = 0
								this.activate(line.item)
							} else {
								lastClick = Date.now()
							}
						}
					})

					on(line.btn, "contextmenu", (ev: MouseEvent) => {
						if (line.item) {
							ev.preventDefault()
							ev.stopPropagation()
							this.select([line.item])
							this.openRowMenu(line.item, line.btn, { x: ev.clientX, y: ev.clientY })
						}
					})

					on(req(elem, ".btr-explorer-more"), "click", (ev) => {
						ev.stopPropagation()
						ev.stopImmediatePropagation()
						ev.preventDefault()

						if (line.item) {
							const open = !this.activeView.open.has(line.item)

							// Shift takes the whole branch along.
							if (ev.shiftKey) {
								this.setBranchOpen(line.item, open, this.activeView)
							} else {
								this.setIsItemOpen(line.item, open, this.activeView)
							}
						}
					})

					this.innerList.append(elem)
					this.lines.push(line)
				}
			} else if (this.lines.length > numVisibleLines) {
				for (let i = numVisibleLines; i <= this.lines.length; i++) {
					const line = this.lines.pop()
					line?.elem.remove()
				}
			}

			const filterView = this.filterView

			if (filterView.query !== this.currentFilter || filterView.model !== model) {
				filterView.query = this.currentFilter
				filterView.model = model
				filterView.matches.clear()
				filterView.visible.clear()
				filterView.open.clear()
				filterView.open.add(model)
				filterView.numOpenDescendants.clear()
				filterView.maxOpenWidth.clear()

				if (filterView.query) {
					this.filterInput.parentElement?.classList.add("loading")

					filterView.running = {
						words: filterView.query
							.split(" ")
							.filter((x) => x)
							.map((x) => x.toLowerCase()),
						current: model,
						stack: [],
						index: 0,
					}
				} else {
					this.filterInput.parentElement?.classList.remove("loading")

					delete filterView.running
				}
			}

			const view = filterView.query ? filterView : this.defaultView
			this.activeView = view

			if (!model.calculatedWidths || view.running) {
				this.pendingWork = true
			}

			if (!model.calculatedWidths && !model.doingStuff) {
				model.doingStuff = true

				setTimeout(() => {
					model.doingStuff = false

					if (!model.widthCalc) {
						model.widthCalc = {
							stack: [],
							current: model,
							index: 0,
						}

						model.width = 50
						model.maxWidth = 50
					}

					const startTime = performance.now()
					const endTime = startTime + 4

					const running = model.widthCalc

					outer: while (performance.now() < endTime) {
						while (running.index >= running.current.children.length) {
							this.bubbleItem(running.current, this.defaultView, false)

							if (!running.stack.length) {
								delete model.widthCalc
								model.calculatedWidths = true
								break outer
							}

							running.index = must(running.stack.pop(), "walk index")
							running.current = must(running.current.parent, "walk parent")
						}

						const item = must(running.current.children[running.index], "walk item")
						running.index += 1

						const width = getLineWidth(item.inst.Name, running.stack.length)
						item.width = width

						if (width > (model.maxWidth ?? Infinity)) {
							model.maxWidth = width
						}

						if (item.children.length > 0) {
							running.stack.push(running.index)
							running.current = item
							running.index = 0
						}
					}
				}, 0)
			}

			const viewRunning = view.running

			if (viewRunning && !view.doingStuff) {
				view.doingStuff = true

				setTimeout(() => {
					view.doingStuff = false

					// The filter changed since this was queued. The old walk would add its matches to the new one.
					if (view.running !== viewRunning) {
						return
					}

					const startTime = performance.now()
					const endTime = startTime + 4

					const running = viewRunning

					while (performance.now() < endTime) {
						while (running.stack.length && running.index >= running.current.children.length) {
							running.index = must(running.stack.pop(), "walk index")
							running.current = must(running.current.parent, "walk parent")
						}

						const item = running.current.children[running.index]

						if (!item) {
							delete view.running
							this.filterInput.parentElement?.classList.remove("loading")
							break
						}

						running.index += 1

						if (filterMatches(running.words, item.inst.Name, item.inst.ClassName)) {
							view.matches.add(item)

							let bubble: TreeNode | undefined = item
							while (bubble && !view.visible.has(bubble)) {
								view.visible.add(bubble)
								view.open.add(bubble)

								this.bubbleItem(bubble, view, false)
								bubble = bubble.parent
							}

							if (bubble) {
								this.bubbleItem(bubble, view, true)
							}
						}

						if (item.children.length > 0) {
							running.stack.push(running.index)
							running.current = item
							running.index = 0
						}
					}
				}, 0)
			}

			this.innerList.style.paddingTop = `${visibleStartOffset * this.lineHeight}px`
			this.innerList.style.height = `${(view.numOpenDescendants.get(model) ?? 0) * this.lineHeight + 4}px`
			this.innerList.style.width = `${model.calculatedWidths ? (view.maxOpenWidth.get(model) ?? model).width : model.maxWidth}px`

			const dark = isDarkTheme()

			const setLineItem = (line: Line, item: TreeItem | undefined, depth = 0) => {
				if (item !== line.item) {
					line.item = item

					if (item) {
						line.nameLabel.textContent = item.inst.Name

						line.btn.classList.toggle(
							"btr-explorer-has-children",
							item ? item.children.length > 0 : false,
						)

						line.btn.style.paddingLeft = `${depth * 20}px`
						line.btn.style.display = ""
					} else {
						line.btn.style.display = "none"
					}
				}

				if (item) {
					const url = classIcon(item.inst.ClassName, dark)

					if (url === undefined) {
						this.pendingWork = true
					}

					const key = url ?? `${url}:${item.inst.ClassName}`

					if (key !== line.iconKey) {
						line.iconKey = key
						line.icon.style.backgroundImage = url ? `url("${url}")` : url === null ? "" : "none"
						line.icon.style.backgroundSize = url ? "16px 16px" : ""
						line.icon.style.backgroundPosition = url
							? "center"
							: `-${ApiDump.getExplorerIconIndex(item.inst.ClassName) * 16}px 0`
					}
				}

				line.nameLabel.style.opacity =
					view.query && !(item && view.matches.has(item))
						? !(item && view.visible.has(item))
							? "0.2"
							: "0.5"
						: ""
				line.btn.classList.toggle("closed", item ? !this.activeView.open.has(item) : false)
				const selected = item ? this.selection.includes(item) : false
				line.btn.classList.toggle("selected", selected)

				if (item) {
					setAttr(line.btn, "aria-level", String(depth + 1))
					setAttr(line.btn, "aria-selected", String(selected))

					if (item.children.length) {
						setAttr(line.btn, "aria-expanded", String(this.activeView.open.has(item)))
					} else {
						line.btn.removeAttribute("aria-expanded")
					}

					if (selected) {
						setAttr(this.listElement, "aria-activedescendant", line.btn.id)
					}
				}
			}

			const stack: number[] = []
			let counter = 0

			let current: TreeNode = model
			let currentIndex = 0

			for (let i = 0; i < numVisibleLines; i++) {
				const itemIndex = visibleStartOffset + i
				const line = must(this.lines[i], "explorer line")
				let selectedItem: TreeItem | undefined

				while (true) {
					while (stack.length && currentIndex >= current.children.length) {
						currentIndex = must(stack.pop(), "walk index")
						current = must(current.parent, "walk parent")
					}

					const item = current.children[currentIndex]
					if (!item) {
						break
					}

					if (!this.isItemVisible(item, view)) {
						currentIndex += 1
						continue
					}

					if (counter >= itemIndex) {
						selectedItem = item
						break
					}

					currentIndex += 1
					counter += 1

					const numOpenDescendants = view.numOpenDescendants.get(item) ?? 0

					if (view.open.has(item) && numOpenDescendants > 0) {
						if (counter + numOpenDescendants <= itemIndex) {
							counter += numOpenDescendants
						} else {
							stack.push(currentIndex)
							current = item
							currentIndex = 0
						}
					}
				}

				setLineItem(line, selectedItem, stack.length)
			}
		}

		setActive(bool: boolean) {
			if (this.active !== !!bool) {
				this.active = !!bool

				if (this.active) {
					this.invalidate()
				} else {
					if (this.raf !== null) {
						cancelAnimationFrame(this.raf)
					}
					this.raf = null

					if (this.sourceViewerModal) {
						this.closeSourceViewer()
					}
				}
			}
		}
	}
})()
