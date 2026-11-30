import { IS_DEV_MODE } from "@/platform/env"
import { trapScroll } from "@/dom/util"
import { html } from "@/dom/html"
import { btrLocalStorage } from "@/platform/localStorage"
import { delay, stringToBuffer } from "@/util"
import { loadOptionalFeature } from "@/engine/loadFeature"
import { SourceViewer } from "@/engine/sourceViewer"
import { ApiDump } from "@/engine/ApiDump"
import { AssetCache } from "@/engine/AssetCache"
import { BrickColor } from "@/engine/Constants"
import { ByteReader } from "@/engine/Parser/ByteReader"
import { contentUri } from "@/engine/Parser/ModelParser"
import { on } from "@/dom/events"
import { findAll, req } from "@/dom/query"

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
	const fixNums = (arr: number[]) => arr.map((x: any) => fixNum(x))

	const sortPropertyGroups = (a: any, b: any) =>
		a.Order === b.Order ? (a.Name < b.Name ? -1 : 1) : a.Order - b.Order
	const sortChildren = (a: any, b: any) => {
		const ao = ApiDump.getExplorerOrder(a.inst.ClassName)
		const bo = ApiDump.getExplorerOrder(b.inst.ClassName)
		return ao !== bo ? ao - bo : a.inst.Name < b.inst.Name ? -1 : 1
	}

	const widthCalcCanvas = document.createElement("canvas")
	const ctx = widthCalcCanvas.getContext("2d")
	ctx!.font = `300 12px "Source Sans Pro", Arial, Helvetica, sans-serif`

	const getLineWidth = (text: string, depth: number) => {
		return ctx!.measureText(text).width + 47 + depth * 20
	}

	return class {
		[key: string]: any

		constructor() {
			this.models = []
			this.selection = []

			this.sourceViewerTabs = []
			this.selectedSourceViewerTab = null
			this.sourceViewerModal = null

			this.modelCounter = 0
			this.lineHeight = 20
			this.active = false

			this.currentFilter = ""
			this.lines = []

			window.explorer = this

			this.filterView = {
				query: "",
				model: null as any,
				matches: new Set(),
				visible: new Set(),
				open: new Set(),
				numOpenDescendants: new Map(),
				maxOpenWidth: new Map(),
			}

			this.defaultView = {
				numOpenDescendants: new Map(),
				maxOpenWidth: new Map(),
				open: new Set(),
			}

			this.loadingText = "Loading"

			const element = (this.element = html` <div class="btr-explorer-parent">
					<div class="btr-explorer">
						<div class="btr-explorer-header">
							Explorer
							<div class="btr-dropdown-container" style="display: none">
								<button class="btr-dropdown-btn">
									<span class="btr-dropdown-label"></span>
									<span class="icon-down-16x16" style="vertical-align:initial"></span>
								</button>
								<ul class="btr-dropdown-menu" style="position:absolute;display:none"></ul>
							</div>
						</div>
						<div class="btr-explorer-filter">
							<input class="btr-explorer-filter-input" type="text" placeholder="Filter model" />
						</div>
						<div class="btr-explorer-list" style="display:none">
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
			this.dropdown = req(this.element, ".btr-dropdown-container")
			this.innerList = req(this.element, ".btr-explorer-inner-list")
			this.listStatus = req(this.element, ".btr-explorer-list-status")

			const dropdownBtn = req(element, ".btr-dropdown-btn")
			const dropdownMenu = req(element, ".btr-dropdown-menu")

			on(req(element, ".btr-explorer-list"), "click", () => {
				this.select([])
			})

			on(element, "click", (ev: Event) => {
				ev.stopPropagation()
			})

			this.filterInput = req(element, ".btr-explorer-filter-input")

			on(this.filterInput, "input", () => {
				this.setFilter(this.filterInput.value)
			})

			on(dropdownBtn, "click", (ev: Event) => {
				ev.stopPropagation()
				dropdownMenu.style.display = dropdownMenu.style.display === "none" ? "block" : "none"
			})

			on(
				document,
				"click",
				(ev) => {
					if (
						dropdownMenu.style.display !== "none" &&
						!dropdownMenu.parentNode!.contains(ev.target as Node)
					) {
						dropdownMenu.style.display = "none"
					}
				},
				{ capture: true },
			)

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

			this.sourceViewerModal.remove()
			this.sourceViewerModal = null

			document.body.style.overflow = ""

			req(this.element, ".btr-properties").classList.remove("keepopen")
		}

		async openSourceViewer(inst: any, propName: string) {
			if (!this.sourceViewerLoadPromise) {
				this.sourceViewerLoadPromise = loadOptionalFeature("sourceViewer").then(async () => {
					await delay(16) // wait for styles to load in
				})
			}

			await this.sourceViewerLoadPromise

			if (!this.sourceViewerModal) {
				this.sourceViewerModal = html`
				<div class=btr-sourceviewer-modal>
					<div class=btr-sourceviewer-container>
						<div class=btr-sourceviewer-header>
							<div class=btr-sourceviewer-settings-button></div>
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
				</div>`

				on(this.sourceViewerModal, "mousedown", (ev: Event) => {
					ev.preventDefault()
					ev.stopImmediatePropagation()

					this.closeSourceViewer()
				})
				on(this.sourceViewerModal, "click", (ev: Event) => {
					ev.stopImmediatePropagation()
				})

				on(req(this.sourceViewerModal, ".btr-sourceviewer-container"), "mousedown", (ev: Event) => {
					ev.stopImmediatePropagation()
				})

				on(req(this.sourceViewerModal, ".btr-sourceviewer-settings-button"), "click", (ev: Event) => {
					ev.preventDefault()
					ev.stopImmediatePropagation()

					;(ev.target as HTMLElement).classList.toggle("active")
				})

				const svSettings: Record<string, any> = {
					tabwidth: 4,
					wrapping: true,
					whitespace: true,
				}

				try {
					const data = btrLocalStorage.getItem("svSettings")

					if (data) {
						for (const [key, value] of Object.entries(data) as [string, any][]) {
							if (key in svSettings && typeof value === typeof svSettings[key]) {
								svSettings[key] = value
							}
						}
					}
				} catch (ex) {
					console.error(ex)
				}

				const update = (_setting?: any) => {
					btrLocalStorage.setItem("svSettings", svSettings)

					req(this.sourceViewerModal, ".btr-sourceviewer-content").style = `
					--sv-tabwidth:${svSettings.tabwidth};
					${svSettings.wrapping ? "" : "--sv-wrapping:pre;"}
					${svSettings.whitespace ? "" : "--sv-whitespace:none;"};`
				}

				for (const setting of Object.keys(svSettings)) {
					update(setting)
				}

				for (const input of findAll(
					this.sourceViewerModal,
					".btr-sourceviewer-setting-value input",
				)) {
					const setting = input.dataset.svSetting!

					if (input.type === "checkbox") {
						input.checked = svSettings[setting]

						on(input, "change", () => {
							svSettings[setting] = input.checked
							update(setting)
						})
					} else {
						input.value = svSettings[setting]

						on(input, "change", () => {
							svSettings[setting] = input.value
							update(setting)
						})
					}
				}

				trapScroll(this.sourceViewerModal)
				document.body.append(this.sourceViewerModal)
				document.body.style.overflow = "hidden"

				req(this.element, ".btr-properties").classList.add("keepopen")

				const list0 = req(this.element, ".btr-explorer-list")
				const list1 = req(this.element, ".btr-properties-list")

				const top0 = list0.scrollTop
				const top1 = list1.scrollTop

				this.originalParent = this.element.parentNode
				req(this.sourceViewerModal, ".btr-sourceviewer-explorer").append(this.element)

				list0.scrollTop = top0
				list1.scrollTop = top1
			}

			let tab = this.sourceViewerTabs.find((x: any) => x.inst === inst && x.propName === propName)

			if (!tab) {
				const btn = html`<div class="btr-sourceviewer-tab">
					${inst.Name}
					<div class="btr-sourceviewer-tab-close">×</div>
				</div>`
				req(this.sourceViewerModal, ".btr-sourceviewer-header").append(btn)

				on(btn, "click", (ev) => {
					ev.stopPropagation()
					ev.preventDefault()

					if (this.selectedSourceViewerTab !== tab) {
						this.openSourceViewer(inst, propName)
					}
				})

				on(req(btn, ".btr-sourceviewer-tab-close"), "click", (ev) => {
					ev.stopPropagation()
					ev.preventDefault()

					const index = this.sourceViewerTabs.indexOf(tab)
					this.sourceViewerTabs.splice(index, 1)

					tab.btn.remove()

					if (this.selectedSourceViewerTab === tab) {
						const nextTab = this.sourceViewerTabs[index] || this.sourceViewerTabs[index - 1]

						if (nextTab) {
							this.openSourceViewer(nextTab.inst, nextTab.propName)
						} else {
							this.closeSourceViewer()
						}
					}
				})

				tab = { inst, propName, btn }
				this.sourceViewerTabs.push(tab)
			}

			if (this.selectedSourceViewerTab) {
				this.selectedSourceViewerTab.btn.classList.remove("active")
			}

			tab.btn.classList.add("active")
			this.selectedSourceViewerTab = tab

			const content = req(this.sourceViewerModal, ".btr-sourceviewer-content")
			content.replaceChildren()

			const source = inst.Properties[propName]?.value || ""
			SourceViewer.init(content, source)

			req(this.sourceViewerModal, ".btr-sourceviewer-content").scrollTop = 0
		}

		updateProperties() {
			const properties = req(this.element, ".btr-properties")
			const header = req(properties, ".btr-properties-header")
			const propertyContainer = req(properties, ".btr-properties-container")
			propertyContainer.replaceChildren()

			if (!this.selection.length) {
				header.textContent = "Properties"
				properties.classList.add("closed")
				return
			}

			properties.classList.remove("closed")

			const target = this.selection[0].inst
			header.textContent = `Properties - ${target.ClassName} "${target.Name}"`

			const hidden = <Record<string, any>>{
				AttributesSerialize: true,
				Tags: true,
			}

			if (!target.DefinesCapabilities) {
				hidden.Sandboxed = true
				hidden.Capabilities = true
			}

			// oxlint-disable-next-line eslint/eqeqeq
			if (target.SourceAssetId == -1) {
				// intentional == to account for bigints
				hidden.SourceAssetId = true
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

			const groups: Record<string, any> = {
				Tags: {
					Name: "Tags",
					Order: 1001,
					Properties: [] as any[],
				},
				Attributes: {
					Name: "Attributes",
					Order: 1002,
					Properties: [] as any[],
				},
			}

			for (let [name, prop] of Object.entries(target.Properties) as [string, any][]) {
				if (RenamedProperties[name] && RenamedProperties[name] in target.Properties) {
					continue
				}

				name = RenamedProperties[name] || name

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

			if ("Tags" in target.Properties && target.Properties.Tags.value.length > 0) {
				for (const tag of target.Properties.Tags.value.split("\0")) {
					groups.Tags.Properties.push([tag] as any)
				}
			}

			if (
				"AttributesSerialize" in target.Properties &&
				target.Properties.AttributesSerialize.value.length > 0
			) {
				const reader = new ByteReader(stringToBuffer(target.Properties.AttributesSerialize.value))

				const numAttributes = reader.UInt32LE()

				outer: for (let i = 0; i < numAttributes; i++) {
					const name = reader.String(reader.UInt32LE())
					const type = reader.UInt8()
					let value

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
						case 0x14:
							value = {
								type: "CFrame",
								value: [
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
								],
							}

							const id = reader.UInt8()

							if (id === 0) {
								for (let i = 3; i < 12; i++) {
									value.value[i] = reader.FloatLE()
								}
							} else {
								const faces = [
									[1, 0, 0],
									[0, 1, 0],
									[0, 0, 1],
									[-1, 0, 0],
									[0, -1, 0],
									[0, 0, -1],
								]
								const right = faces[Math.floor((id - 1) / 6)]
								const up = faces[(id - 1) % 6]
								const back = [
									right[1] * up[2] - up[1] * right[2],
									right[2] * up[0] - up[2] * right[0],
									right[0] * up[1] - up[0] * right[1],
								]

								for (let i = 0; i < 3; i++) {
									value.value[3 + i * 3] = right[i]
									value.value[4 + i * 3] = up[i]
									value.value[5 + i * 3] = back[i]
								}
							}

							break
						case 0x15:
							value = {
								type: "EnumAttribute",
								value: [reader.String(reader.UInt32LE()), reader.UInt32LE()],
							}
							break
						case 0x17:
							value = { type: "NumberSequence", value: [] as any[] }

							const numberSequenceLength = reader.UInt32LE()

							for (let i = 0; i < numberSequenceLength; i++) {
								value.value.push({
									Envelope: reader.FloatLE(),
									Time: reader.FloatLE(),
									Value: reader.FloatLE(),
								})
							}
							break
						case 0x19:
							value = { type: "ColorSequence", value: [] as any[] }

							const colorSequenceLength = reader.UInt32LE()

							for (let i = 0; i < colorSequenceLength; i++) {
								value.value.push({
									Envelope: reader.FloatLE(),
									Time: reader.FloatLE(),
									Value: [reader.FloatLE(), reader.FloatLE(), reader.FloatLE()],
								})
							}
							break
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

					groups.Attributes.Properties.push([name, value] as any)
				}
			}

			for (const group of Object.values(groups).toSorted(sortPropertyGroups) as any[]) {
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
					group.Properties.sort((a: any, b: any) =>
						a[0].toLowerCase() < b[0].toLowerCase() ? -1 : 1,
					)
				} else {
					group.Properties.sort((a: any, b: any) => (a[0] < b[0] ? -1 : 1))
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
							valueItem.textContent = value
							break
						case "float":
						case "double":
							valueItem.textContent = String(fixNum(value))
							break
						case "string":
						case "UniqueId": {
							const input = html<HTMLInputElement>`<input type="text" readonly />`

							const tooLong = value.length > 120
							if (tooLong || value.includes("\n") || name.includes("Source")) {
								input.value = input.title = tooLong ? value.slice(0, 117) + "..." : value

								const more = html<HTMLAnchorElement>`<a class="more" title="View Source"
									>...</a
								>`
								on(more, "click", () => this.openSourceViewer(target, name))

								valueItem.append(more)
							} else {
								const id = AssetCache.getAssetIdFromUrl(value)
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

								input.value = input.title = value
							}

							valueItem.append(input)
							break
						}
						case "bool": {
							const input = html<HTMLInputElement>`<input type="checkbox" />`
							input.checked = value
							valueItem.append(input)

							on(input, "change", () => (input.checked = value))
							break
						}
						case "Instance":
							valueItem.textContent = value ? value.Name : ""
							break
						case "CFrame":
						case "Vector2":
						case "Vector3":
						case "Vector2int16":
						case "Vector3int16":
							valueItem.textContent = fixNums(value).join(", ")
							break
						case "Color3": {
							const rgb = value.map((x: any) => Math.round(x * 255))
							valueItem.textContent = `[${rgb.join(", ")}]`
							valueItem.prepend(
								html`<span
									class="btr-color3-preview"
									style="background-color:rgb(${rgb.join(",")})"
								></span>`,
							)
							break
						}
						case "BrickColor":
							valueItem.textContent =
								BrickColor[value]?.name || String(value) + " (Unknown BrickColor)"
							if (BrickColor[value]) {
								valueItem.prepend(
									html`<span
										class="btr-color3-preview"
										style="background-color:rgb(${BrickColor[value].color.join(",")})"
									></span>`,
								)
							}
							break
						case "EnumAttribute":
							valueItem.textContent = `${ApiDump.getEnumName(value[0], value[1]) || `Enum.${value[0]} ${value[1]}`}`
							break
						case "Enum":
							valueItem.textContent = `${ApiDump.getPropertyEnumName(target.ClassName, name, value) || value}`
							break
						case "Rect2D":
							valueItem.textContent = `{${fixNums(value[0]).join(", ")}}, {${fixNums(value[1]).join(", ")}}`
							break
						case "UDim":
							valueItem.textContent = `${fixNums(value).join(", ")}`
							break
						case "UDim2":
							valueItem.textContent = `{${fixNums(value[0]).join(", ")}}, {${fixNums(value[1]).join(", ")}}`
							break
						case "PhysicalProperties":
							valueItem.textContent = value
								? fixNums([
										value.Density,
										value.Friction,
										value.Elasticity,
										value.FrictionWeight,
										value.ElasticityWeight,
										value.AcousticAbsorption,
									]).join(", ")
								: "false"
							break
						case "Font":
							valueItem.textContent = `{ Family = ${value.Family}, Weight = ${ApiDump.getEnumName("FontWeight", value.Weight) ?? value.Weight}, Style = ${ApiDump.getEnumName("FontStyle", value.Style) ?? value.Style} }`
							break
						case "NumberSequence":
							valueItem.textContent = value
								.map((x: any) => `(${fixNums([x.Time, x.Value]).join(", ")})`)
								.join(", ")
							break
						case "NumberRange":
							valueItem.textContent = `${fixNums(value).join(", ")}`
							break
						case "ColorSequence":
							valueItem.textContent = value
								.map(
									(x: any) =>
										`(${fixNums([x.Time])[0]}, (${fixNums(x.Value)
											.map((num) => Math.round(num * 255))
											.join(", ")}))`,
								)
								.join(", ")
							break
						case "Axes":
						case "Faces":
							valueItem.textContent = Object.entries(value)
								.filter((x) => x[1])
								.map((x) => x[0])
								.join(", ")
							break
						case "Ray":
							valueItem.textContent = `{${fixNums(value[0]).join(", ")}}, {${fixNums(value[1]).join(", ")}}`
							break
						case "Content":
							const sourceType = ApiDump.getEnumName("ContentSourceType", value.SourceType)

							if (sourceType === "Uri") {
								valueItem.textContent = value.Uri
							} else if (sourceType === "Object") {
								valueItem.textContent = `{${value.Object}}`
							} else {
								valueItem.textContent = sourceType ?? ""
							}

							break
						case "SecurityCapabilities":
							valueItem.textContent = Object.entries(value)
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

		select(items: any[]) {
			this.selection.splice(0, this.selection.length)

			for (const item of items) {
				this.selection.push(item)
			}

			this.updateProperties()
		}

		setFilter(filter: any) {
			this.filterInput.value = filter // untrimmed, or typing a space would be eaten
			this.currentFilter = filter.trim()
		}

		selectModel(model: any) {
			this.selectedModel = model

			req(this.dropdown, ".btr-dropdown-menu").style.display = "none"
			req(this.dropdown, ".btr-dropdown-label").textContent = model.title

			req(this.element, ".btr-explorer-list").style.display = ""
			req(this.element, ".btr-explorer-loading").style.display = "none"

			for (const li of findAll(this.dropdown, `.btr-dropdown-menu > li`)) {
				li.classList.toggle("selected", Number(li.getAttribute("btr-model-id")) === model.id)
			}

			this.setFilter("")
			this.select([])
		}

		isItemVisible(item: any, view: any) {
			if (view === this.defaultView) {
				return true
			}

			return view.visible.has(item)
		}

		bubbleItem(item: any, view: any, canBubble = true) {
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

							if (childMaxOpenWidth.width > maxOpenWidth.width) {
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

		createItem(children?: any, open?: any) {
			const item: Record<string, any> = {
				numDescendants: 0,
				children: [],
			}

			if (open) {
				this.defaultView.open.add(item)
			}

			for (const childInst of children) {
				const child = this.createItem(childInst.Children, open)
				child.inst = childInst
				child.parent = item

				this.bubbleItem(child, this.defaultView, false)

				item.numDescendants += child.numDescendants + 1
				item.children.push(child)
			}

			item.children.sort(sortChildren)

			this.bubbleItem(item, this.defaultView, false)
			return item
		}

		setIsItemOpen(item: any, bool: boolean, view: any) {
			if (view.open.has(item) === !!bool) {
				return
			}

			if (bool) {
				view.open.add(item)
			} else {
				view.open.delete(item)
			}

			this.bubbleItem(item, view)
		}

		addModel(title: string, modelContents: any, params = {}) {
			const modelId = this.modelCounter++

			const btn = html`<li btr-model-id="${modelId}"><a title="${title}">${title}</a></li>`
			const didModelLoad = Array.isArray(modelContents)

			const model = this.createItem(didModelLoad ? modelContents : [], (params as any)?.open ?? true)
			model.id = modelId
			model.didLoad = didModelLoad
			model.isRoot = true
			model.title = title

			this.setIsItemOpen(model, true, this.defaultView)

			on(btn, "click", () => this.selectModel(model))

			req(this.dropdown, ".btr-dropdown-menu").append(btn)
			this.models.push(model)

			if (this.models.length === 1) {
				this.selectModel(model)
			} else {
				this.dropdown.style.display = ""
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

			const visibleHeightPx = this.innerList.parentNode.clientHeight
			const visibleOffsetPx = this.innerList.parentNode.scrollTop

			const addedLines = 5

			const visibleStartOffset = Math.max(0, Math.floor(visibleOffsetPx / this.lineHeight) - addedLines)
			const visibleEndOffset =
				visibleStartOffset + Math.ceil(visibleHeightPx / this.lineHeight) + 1 + addedLines

			const numVisibleLines = visibleEndOffset - visibleStartOffset

			if (this.lines.length < numVisibleLines) {
				for (let i = this.lines.length; i < numVisibleLines; i++) {
					const elem = html` <div class="btr-explorer-item-container">
						<div class="btr-explorer-item">
							<div class="btr-explorer-more"></div>
							<div class="btr-explorer-icon"></div>
							<span class="btr-explorer-item-name"></span>
						</div>
					</div>`

					const line = {
						elem: elem,
						btn: req(elem, ".btr-explorer-item"),
						icon: req(elem, ".btr-explorer-icon"),
						nameLabel: req(elem, ".btr-explorer-item-name"),
						item: null as any,
					}

					let lastClick = 0

					on(line.btn, "click", (ev) => {
						ev.stopPropagation()
						ev.stopImmediatePropagation()
						ev.preventDefault()

						if (line.item) {
							this.select([line.item])

							if (Date.now() - lastClick < 500) {
								lastClick = 0

								switch (line.item.inst.ClassName) {
									case "Script":
									case "LocalScript":
									case "ModuleScript":
										this.openSourceViewer(line.item.inst, "Source")
										break
									default:
										line.btn.classList.toggle("closed")
								}
							} else {
								lastClick = Date.now()
							}
						}
					})

					on(req(elem, ".btr-explorer-more"), "click", (ev) => {
						ev.stopPropagation()
						ev.stopImmediatePropagation()
						ev.preventDefault()

						if (line.item) {
							this.setIsItemOpen(
								line.item,
								!this.activeView.open.has(line.item),
								this.activeView,
							)
						}
					})

					this.innerList.append(elem)
					this.lines.push(line)
				}
			} else if (this.lines.length > numVisibleLines) {
				for (let i = numVisibleLines; i <= this.lines.length; i++) {
					const line = this.lines.pop()
					line.elem.remove()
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
					this.filterInput.parentNode.classList.add("loading")

					filterView.running = {
						words: filterView.query
							.split(" ")
							.filter((x: any) => x)
							.map((x: any) => x.toLowerCase()),
						current: model,
						stack: [],
						index: 0,
					}
				} else {
					this.filterInput.parentNode.classList.remove("loading")

					delete filterView.running
				}
			}

			const view = filterView.query ? filterView : this.defaultView
			this.activeView = view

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

							running.index = running.stack.pop()
							running.current = running.current.parent
						}

						const item = running.current.children[running.index]
						running.index += 1

						item.width = getLineWidth(item.inst.Name, running.stack.length)

						if (item.width > model.maxWidth) {
							model.maxWidth = item.width
						}

						if (item.children.length > 0) {
							running.stack.push(running.index)
							running.current = item
							running.index = 0
						}
					}
				}, 0)
			}

			if (view.running && !view.doingStuff) {
				view.doingStuff = true

				setTimeout(() => {
					view.doingStuff = false

					const startTime = performance.now()
					const endTime = startTime + 4

					const running = view.running

					while (performance.now() < endTime) {
						while (running.stack.length && running.index >= running.current.children.length) {
							running.index = running.stack.pop()
							running.current = running.current.parent
						}

						const item = running.current.children[running.index]

						if (!item) {
							delete view.running
							this.filterInput.parentNode.classList.remove("loading")
							break
						}

						running.index += 1

						const name = item.inst.Name.toLowerCase()
						const className = item.inst.ClassName.toLowerCase()
						let matches = true

						for (const word of running.words) {
							if (!name.includes(word) && !className.includes(word)) {
								matches = false
								break
							}
						}

						if (matches) {
							view.matches.add(item)

							let bubble = item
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

			const setLineItem = (line: any, item: any, depth = 0) => {
				if (item !== line.item) {
					line.item = item

					if (item) {
						const icon = ApiDump.getExplorerIconIndex(item.inst.ClassName)

						line.icon.style.backgroundPosition = `-${icon * 16}px 0`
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

				line.nameLabel.style.opacity =
					view.query && !view.matches.has(item) ? (!view.visible.has(item) ? "0.2" : "0.5") : ""
				line.btn.classList.toggle("closed", item ? !this.activeView.open.has(item) : false)
				line.btn.classList.toggle("selected", item ? this.selection.includes(item) : false)
			}

			const stack: any[] = []
			let counter = 0

			let current = model
			let currentIndex = 0

			for (let i = 0; i < numVisibleLines; i++) {
				const itemIndex = visibleStartOffset + i
				const line = this.lines[i]
				let selectedItem

				while (true) {
					while (stack.length && currentIndex >= current.children.length) {
						currentIndex = stack.pop()
						current = current.parent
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
					const updateLoop = () => {
						this.raf = requestAnimationFrame(updateLoop)
						this.update()
					}

					this.raf = requestAnimationFrame(updateLoop)
				} else {
					cancelAnimationFrame(this.raf)
					this.raf = null

					if (this.sourceViewerModal) {
						this.closeSourceViewer()
					}
				}
			}
		}
	}
})()
