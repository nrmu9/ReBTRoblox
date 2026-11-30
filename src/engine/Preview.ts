import * as THREE from "three"
import { IS_CHROME } from "@/platform/env"
import { html } from "@/dom/html"
import { delay, ready } from "@/util"
import { SETTINGS } from "@/platform/settings"
import { AssetCache } from "@/engine/AssetCache"
import { RobloxApi } from "@/api/RobloxApi"
import { thumbnails } from "@/api/cache"
import { RBXScene } from "@/engine/Scene"
import {
	AccessoryAssetTypeIds,
	AnimationPreviewAssetTypeIds,
	WearableAssetTypeIds,
} from "@/engine/assetTypes"
import { loggedInUserPromise } from "@/runtime/user"
import { find, findAll, req } from "@/dom/query"
import { EventEmitter } from "@/engine/EventEmitter"
import { on, off } from "@/dom/events"

const outfitCache: Record<string, Promise<any>> = {}
// Waits before each new try at an avatar or outfit lookup.
const LOOKUP_RETRY_DELAYS = [1000, 3000]

/** Only a good answer is kept; a failed one is tried again, and again on the next call. */
const keepIfGood = (key: string, fetch: () => Promise<any>, isGood: (data: any) => boolean) => {
	if (!outfitCache[key]) {
		const tryFetch = async (tries: number): Promise<any> => {
			const data = await fetch().catch(() => null)

			if (isGood(data)) {
				return data
			}

			if (tries >= LOOKUP_RETRY_DELAYS.length) {
				throw new Error(`Could not load ${key}`)
			}

			await delay(LOOKUP_RETRY_DELAYS[tries])
			return tryFetch(tries + 1)
		}

		const promise = tryFetch(0)
		outfitCache[key] = promise
		promise.catch(() => {
			if (outfitCache[key] === promise) {
				delete outfitCache[key]
			}
		})
	}

	return outfitCache[key]
}

const isAppearance = (data: any) =>
	!!data && typeof data === "object" && Array.isArray(data.assets) && !!data.bodyColor3s

function getAvatarRules() {
	return keepIfGood(
		"rules",
		() => RobloxApi.avatar.getAvatarRules(),
		(data) => !!data?.scales,
	)
}

function solveBodyColors(bodyColor3s: any) {
	const bodyColors: Record<string, any> = {}

	for (const [name, value] of Object.entries(bodyColor3s) as [string, any][]) {
		const key = name.slice(0, -6) // remove Color3 from the end
		bodyColors[key] = `#${value}`
	}

	return bodyColors
}

function getOutfitData(id: any) {
	return keepIfGood(`outfit${id}`, () => RobloxApi.avatar.getOutfitDetails(id), isAppearance).then(
		(data) => {
			data = { ...data }

			data.scales = data.scale
			delete data.scale

			data.bodyColors = solveBodyColors(data.bodyColor3s)
			delete data.bodyColor3s

			return data
		},
	)
}

function getPlayerAppearance(userId: number) {
	return keepIfGood(`user${userId}`, () => RobloxApi.avatar.getUserAvatar(userId), isAppearance).then(
		(data) => {
			data = { ...data }

			data.bodyColors = solveBodyColors(data.bodyColor3s)
			delete data.bodyColor3s

			return data
		},
	)
}

function getCurrentAppearance() {
	return keepIfGood("current", () => RobloxApi.avatar.getCurrentAvatar(), isAppearance).then(
		(data) => {
			data = { ...data }

			data.bodyColors = solveBodyColors(data.bodyColor3s)
			delete data.bodyColor3s

			return data
		},
		// Signed out or refused: the default look still shows the item.
		() => getOutfitData(1116516198),
	)
}

const PREVIEW_BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-medium height-1000 padding-x-medium"

const CONTEXT_RESTORE_WAIT = 3000

const SkippableAssetTypes = [
	19, // Gear
	24, // Animation
	48,
	49,
	50,
	51,
	52,
	53,
	54,
	55,
	56,
	61,
	78, // Avatar Animations
]

const LayeredAssetTypes = [64, 65, 66, 67, 68, 69, 70, 71, 72]

const R15Anims = [507766388, 507766951, 507766666]
const R6Anims = [180435571, 180435792]

const R6AnimParts = ["Torso", "Left Arm", "Right Arm", "Left Leg", "Right Leg"]

class AvatarPreviewer extends EventEmitter {
	[key: string]: any

	constructor(opts = {}) {
		super()

		this.enabled = false
		this.initialized = false

		this.scene = new RBXScene.AvatarScene()
		this.avatar = this.scene.avatar

		this.container = html`<div class="btr-preview-container"></div>`
		this.container.append(this.scene.canvas)

		this.outfitAssets = new Set()
		this.previewAssets = new Set()

		this.autoLoadPlayerType = "autoLoadPlayerType" in opts ? !!opts.autoLoadPlayerType : true
		this.defaultAnimationsDisabled = !!(opts as any).defaultAnimationsDisabled
		this.initPlayerTypeFromPlayingAnimation = false
		this.outfitAccessoriesVisible = true

		// Max worn per accessory type, from Roblox's avatar rules.
		this.wearingLimits = null as Record<number, number> | null
		void getAvatarRules()
			.then((rules) => {
				this.wearingLimits = Object.fromEntries(
					(rules?.wearableAssetTypes ?? []).map((x: any) => [x.id, x.maxNumber]),
				)
				this.updateOutfitAccessories()
			})
			.catch(() => {})

		this.outfitLoaded = false
		this.shouldLoadOutfit = null

		this.appearance = null
		this.playerType = null

		this.currentAnim = null
		this.loadingAnim = null
		this.playingAnim = null

		this.avatar.on("loadFailed", () => this.trigger("loadFailed"))

		this.avatar.on("layeredRequestStateChanged", (state: any) => {
			this.container.classList.toggle("btr-layered-loading", state === "fetching")
		})

		const invalidLayeredClothingMarker = html`<div class="btr-invalid-layered">!</div>`

		this.avatar.on("hasInvalidLayeredClothingChanged", (hasInvalidLayeredClothing: boolean) => {
			if (this.avatar.hasInvalidAutoSkinnedAccessories && this.canStopAnimationIfAutoSkin) {
				this.stopAnimation()
			}

			if (hasInvalidLayeredClothing) {
				this.container.append(invalidLayeredClothingMarker)
			} else {
				invalidLayeredClothingMarker.remove()
			}
		})
	}

	setEnabled(bool: boolean) {
		if (this.enabled === !!bool) {
			return
		}

		this.enabled = !!bool

		if (this.enabled) {
			if (!this.initialized) {
				this.initialized = true
				this.trigger("init")
			}

			if (!this.outfitLoaded) {
				this._loadOutfit(...(<any[]>(this.shouldLoadOutfit ?? [])))
			}

			if (!this.playingAnim) {
				if (this.avatar.hasInvalidAutoSkinnedAccessories && this.canStopAnimationIfAutoSkin) {
					this.stopAnimation()
				} else if (this.currentAnim) {
					this.loadAnimation(this.currentAnim)
				} else if (!this.defaultAnimationsDisabled) {
					this.loadDefaultAnimation()
				}
			}

			this.scene.start()
			this.trigger("enabled")
		} else {
			this.scene.stop()
			this.trigger("disabled")
		}
	}

	setPlayerType(playerType: string) {
		if (this.playerType === playerType) {
			return
		}

		this.playerType = playerType
		this.scene.avatar.setPlayerType(playerType)

		if (this.enabled) {
			if (!this.currentAnim && !this.defaultAnimationsDisabled) {
				this.loadDefaultAnimation()
			}
		}

		this.trigger("playerTypeChanged", playerType)
	}

	setOutfitAccessoriesVisible(bool: boolean) {
		this.outfitAccessoriesVisible = !!bool
		this.updateOutfitAccessories()
	}

	// Like Roblox's try-on, frees single-item slots (hair, face...); hats are left alone.
	updateOutfitAccessories() {
		const previewed = new Set<number>()

		for (const asset of this.previewAssets) {
			previewed.add(asset.assetTypeId)
		}

		for (const asset of this.outfitAssets) {
			const type = asset.assetTypeId
			if (!AccessoryAssetTypeIds.includes(type)) {
				continue
			}

			const replaced = previewed.has(type) && this.wearingLimits?.[type] === 1
			asset.setEnabled(this.outfitAccessoriesVisible && !replaced)
		}
	}

	setOutfit(outfitId: any, outfitType?: any) {
		this.outfitLoaded = false

		if (this.enabled) {
			this._loadOutfit(outfitId, outfitType)
		} else {
			this.shouldLoadOutfit = [outfitId, outfitType]
		}
	}

	_loadOutfit(...args: any[]) {
		const [outfitId, outfitType] = args
		const debounce = performance.now()
		let outfitPromise

		this.outfitDebounce = debounce
		delete this.shouldLoadOutfit

		if (outfitType === "Outfit" && outfitId) {
			outfitPromise = getOutfitData(outfitId)
		} else if (outfitType === "Player" && outfitId) {
			outfitPromise = getPlayerAppearance(outfitId)
		} else {
			outfitPromise = getCurrentAppearance()
		}

		this.outfitFailed = false
		this.lastOutfitArgs = args

		outfitPromise.then(
			(result: any) => {
				if (this.outfitDebounce !== debounce) {
					return
				}

				this.outfitDebounce = null
				this.onOutfitLoaded(result)
			},
			() => {
				if (this.outfitDebounce !== debounce) {
					return
				}

				this.outfitDebounce = null
				this.outfitFailed = true
				this.trigger("loadFailed")
			},
		)
	}

	/** Everything that failed to load, tried again. */
	retryFailed() {
		this.avatar.retryBase()

		if (this.outfitFailed) {
			this._loadOutfit(...(<any[]>(this.lastOutfitArgs ?? [])))
		}

		for (const asset of [...this.outfitAssets, ...this.previewAssets]) {
			asset.retry()
		}

		if (!this.playingAnim && !this.loadingAnim && this.animationFailedId) {
			this.loadAnimation(this.animationFailedId)
		}
	}

	/** Failed loads that leave the previewed item or the avatar missing. */
	hasFailedLoads() {
		if (this.avatar.baseFailed || this.outfitFailed) {
			return true
		}

		if (this.previewsAnimations && this.animationFailedId) {
			return true
		}

		for (const asset of this.previewAssets) {
			if (asset.hasFailed(this.playerType)) {
				return true
			}
		}

		return false
	}

	onOutfitLoaded(data: any) {
		this.appearance = JSON.parse(JSON.stringify(data))

		this.avatar.setScales(data.scales)
		this.avatar.setBodyColors(data.bodyColors)

		if (!this.playerType && this.autoLoadPlayerType) {
			this.setPlayerType(data.playerAvatarType)
		}

		for (const asset of this.outfitAssets) {
			asset.remove()
		}

		for (const asset of data.assets) {
			if (!SkippableAssetTypes.includes(asset.assetType.id)) {
				this.addAsset(asset.id, asset.assetType.id, asset.meta)
			}
		}

		this.outfitLoaded = true
		this.trigger("appearanceLoaded")
	}

	waitForOutfit() {
		if (this.outfitLoaded) {
			return Promise.resolve()
		}

		return new Promise<void>((resolve) => this.once("appearanceLoaded", () => resolve()))
	}

	waitForAppearance() {
		const promises: any[] = []

		promises.push(
			this.waitForOutfit().then(() => {
				this.avatar.startLoadingAssets()
				return this.avatar.waitForAppearance()
			}),
		)

		if (!this.playingAnim) {
			if (this.currentAnim) {
				this.loadAnimation(this.currentAnim)
			} else if (!this.defaultAnimationsDisabled) {
				this.loadDefaultAnimation()
			}
		}

		if (!this.playingAnim && this.loadingAnim) {
			promises.push(
				new Promise<void>((resolve) => {
					const done = () => {
						this.off("animationPlayed", done)
						this.off("animationFailed", done)
						resolve()
					}

					this.on("animationPlayed", done)
					this.on("animationFailed", done)
				}),
			)
		}

		return Promise.all(promises)
	}

	addAsset(assetId: number, assetTypeId: number | null, meta: any) {
		const asset = this.avatar.addAsset(assetId, assetTypeId, meta)
		if (!asset) {
			return
		}

		this.outfitAssets.add(asset)
		this.updateOutfitAccessories()

		asset.once("remove", () => {
			this.outfitAssets.delete(asset)
			this.updateOutfitAccessories()
		})

		return asset
	}

	addAssetPreview(assetId: number, assetTypeId: number | null, meta: any) {
		if (assetTypeId !== null && LayeredAssetTypes.includes(assetTypeId)) {
			if (!meta) {
				meta = { order: 1, version: 1 }
			}
			meta = { ...meta, order: 10 }
		}

		const asset = this.avatar.addAsset(assetId, assetTypeId, meta)
		if (!asset) {
			return
		}

		asset.setPriority(2)
		asset.on("loadFailed", () => this.trigger("loadFailed"))

		this.previewAssets.add(asset)
		this.updateOutfitAccessories()

		asset.once("remove", () => {
			this.previewAssets.delete(asset)
			this.updateOutfitAccessories()
		})

		return asset
	}

	loadAnimation(assetId: any, fadeIn?: any) {
		this.loadingAnim = assetId

		AssetCache.loadAnimation(assetId, (data: any) => {
			if (this.loadingAnim !== assetId) {
				return
			}

			// Playing null throws, leaving anything waiting on animationPlayed hanging.
			if (!data) {
				this.loadingAnim = null
				this.animationFailedId = assetId
				this.trigger("animationFailed", assetId)

				if (this.previewsAnimations) {
					this.trigger("loadFailed")
				}
				return
			}

			this.animationFailedId = null

			if (this.playingAnim) {
				this.scene.avatar.animator.stop(this.playingAnim.track, this.playingAnim.fadeSwitch)
				this.playingAnim = null
			}

			this.loadingAnim = null
			this.playingAnim = { id: assetId, data: data }

			this.playingAnim.track = this.scene.avatar.animator.play(data, {
				fadeIn: fadeIn ?? 0,
				loop: true,
				onloop:
					!this.currentAnim &&
					(() => {
						if (this.loadingAnim) {
							return
						}
						let animId

						if (R15Anims.includes(this.playingAnim.id)) {
							const roll = Math.random()
							animId = roll < 9 / 11 ? R15Anims[0] : roll < 10 / 11 ? R15Anims[1] : R15Anims[2]
						} else if (R6Anims.includes(this.playingAnim.id)) {
							const roll = Math.random()
							animId = roll < 9 / 10 ? R6Anims[0] : R6Anims[1]
						}

						if (animId && animId !== this.playingAnim.id) {
							this.playingAnim.fadeSwitch = 0.15
							this.loadAnimation(animId, 0.15)
						}
					}),
			})

			if (this.currentAnim && this.initPlayerTypeFromPlayingAnimation) {
				this.initPlayerTypeFromPlayingAnimation = false
				this.setPlayerType(R6AnimParts.some((x: any) => x in data.keyframes) ? "R6" : "R15")
			}

			this.trigger("animationPlayed", assetId)
		})
	}

	loadDefaultAnimation() {
		this.stopAnimation()
		this.canStopAnimationIfAutoSkin = true

		if (this.enabled) {
			this.loadAnimation(this.playerType === "R15" ? R15Anims[0] : R6Anims[0])
		}
	}

	stopAnimation() {
		this.currentAnim = null
		this.loadingAnim = null
		this.canStopAnimationIfAutoSkin = null

		if (this.playingAnim) {
			this.scene.avatar.animator.stop(this.playingAnim.track)
			this.playingAnim = null

			this.trigger("animationStopped")
		}

		this.trigger("currentAnimationChanged", null)
	}

	playAnimation(animId: any) {
		this.stopAnimation()

		this.currentAnim = animId

		if (this.enabled) {
			this.loadAnimation(animId)
		}

		this.trigger("currentAnimationChanged", animId)
	}
}

export class ItemPreviewer extends AvatarPreviewer {
	[key: string]: any

	constructor() {
		super()

		window.scene = this.scene
		// One item at a time here; hover previews leave these off as they open on every card.
		this.avatar.lightShadows = true
		this.currentOutfit = "current"
		this.isVisible = false
		this.animMap = {} as Record<string, any>

		const container = html`<div class="btr-preview-container-itempage"></div>`
		container.append(this.container)
		this.container = container

		const typeSwitch = (this.typeSwitch = html` <div
			class="btr-switch btr-playertype-switch"
			style="position:absolute;top:6px;right:6px"
		>
			<div class="btr-switch-off">R6</div>
			<div class="btr-switch-on">R15</div>
			<input type="checkbox" />
			<div class="btr-switch-flip">
				<div class="btr-switch-off">R6</div>
				<div class="btr-switch-on">R15</div>
			</div>
		</div>`)

		this.dropdown = html` <div
			class="input-group-btn btr-dropdown-container"
			style="position:absolute;top:6px;left:6px;display:none;min-width:100px;max-width:280px;width:auto;"
		>
			<button type="button" class="input-dropdown-btn" data-toggle="dropdown">
				<span
					class="rbx-selection-label"
					data-bind="label"
					style="overflow:hidden;text-overflow:ellipsis;max-width:230px;"
				></span>
				<span class="icon-down-16x16" style="margin-left:8px"></span>
			</button>
			<ul data-toggle="dropdown-menu" class="dropdown-menu" role="menu" style="position:relative"></ul>
		</div>`

		this.dropdownMenu = req(this.dropdown, ".dropdown-menu")

		this.bundleAlts = {}
		this.bundleAnims = html` <div class="btr-bundle-animations" style="display:none">
			<div class="btr-bundle-btn btn-control-xs" data-anim="run" disabled>
				<div class="btr-anim-icon-run"></div>
			</div>
			<div class="btr-bundle-btn btn-control-xs" data-anim="walk" disabled>
				<div class="btr-anim-icon-walk"></div>
			</div>
			<div class="btr-bundle-btn btn-control-xs" data-anim="fall" disabled>
				<div class="btr-anim-icon-fall"></div>
			</div>
			<div class="btr-bundle-btn btn-control-xs" data-anim="jump" disabled>
				<div class="btr-anim-icon-jump"></div>
			</div>
			<div class="btr-bundle-btn btn-control-xs" data-anim="idle" disabled>
				<div class="btr-anim-icon-idle"></div>
			</div>
			<div class="btr-bundle-btn btn-control-xs" data-anim="swim" disabled>
				<div class="btr-anim-icon-swim"></div>
			</div>
			<div class="btr-bundle-btn btn-control-xs" data-anim="climb" disabled>
				<div class="btr-anim-icon-climb"></div>
			</div>
		</div>`

		this.animNameLabel = html`<div class="btr-animation-name"></div>`

		const buttons = (this.buttons = html` <div class="btr-thumb-btn-container">
			<div class="btr-thumb-btn btn-control-xs btr-hats-btn"><span class="btr-icon-hat"></span></div>
			<div class="btr-thumb-btn btn-control-xs btr-body-btn checked">
				<span class="btr-icon-body"></span>
			</div>
			<div class="btr-thumb-btn btn-control-xs btr-preview-btn">
				<span class="btr-icon-preview"></span>
			</div>
			<div class="btr-thumb-popup btr-body-popup">
				<div class="btr-body-outfits">
					<label class="btr-outfit-header">Outfits</label>

					<div class="btr-body-outfit-btn selected" data-outfit="current">
						<div class="btr-body-outfit-icon">
							<img src="" />
						</div>
						<span class="btr-body-outfit-title">Current</span>
					</div>
					<div class="btr-body-outfit-btn" data-outfit="bundle" style="display:none">
						<div class="btr-body-outfit-icon">
							<img
								src="https://tr.rbxcdn.com/0291e3569377d17f1ea852a773ad56a5/110/110/Decal/Png"
							/>
						</div>
						<span class="btr-body-outfit-title">Bundle</span>
					</div>
					<div class="btr-body-outfit-btn" data-outfit="default">
						<div class="btr-body-outfit-icon">
							<img
								src="https://tr.rbxcdn.com/cd6c66bb06aa97e00e4d79169e6d74e5/150/150/Avatar/Png"
							/>
						</div>
						<span class="btr-body-outfit-title">Default</span>
					</div>
				</div>

				<div>
					<label>Height</label>
					<label class="value">90%</label>
					<input type="range" min="0" max="1" value="0" step=".01" data-target="height" />
				</div>

				<div>
					<label>Width</label>
					<label class="value">90%</label>
					<input type="range" min="0" max="1" value="0" step=".01" data-target="width" />
				</div>

				<div>
					<label>Head</label>
					<label class="value">90%</label>
					<input type="range" min="0" max="1" value="0" step=".01" data-target="head" />
				</div>

				<div>
					<label>Body Type</label>
					<label class="value">90%</label>
					<input type="range" min="0" max="1" value="0" step=".01" data-target="bodyType" />
				</div>

				<div>
					<label>Proportions</label>
					<label class="value">90%</label>
					<input type="range" min="0" max="1" value="0" step=".01" data-target="proportion" />
				</div>
			</div>
		</div>`)

		loggedInUserPromise.then((userId) => {
			void thumbnails.lookup({ type: "Avatar", id: userId, size: "150x150" }).then((thumb) => {
				const url = thumb?.imageUrl

				if (url) {
					req(buttons, `.btr-body-outfit-btn[data-outfit="current"] img`).src = url
				}
			})
		})

		container.append(this.dropdown, this.typeSwitch, this.bundleAnims, this.animNameLabel, this.buttons)

		const bodyPopup = req(buttons, ".btr-body-popup")
		const inputSliders: any[] = []

		const loadSliders = (rules: any) => {
			for (const input of findAll(bodyPopup, "input")) {
				const scaleName = input.dataset.target!
				const rule = rules.scales[scaleName]
				const label = input.previousElementSibling!

				const update = () => {
					label.textContent = Math.floor(Number(input.value) * 100 + 0.5) + "%"

					if (IS_CHROME) {
						input.style.setProperty(
							"--btr-input-perc",
							`${((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100}%`,
						)
					}
				}

				on(input, "input", () => {
					update()

					const targetScales = this.appearance.scales
					targetScales[scaleName] = +input.value

					if (scaleName === "width") {
						targetScales.depth = 0.5 + targetScales.width / 2 // Roblox's undocumented depth scaling
					}

					this.scene.avatar.setScales(targetScales)
					this.selectOutfit("custom")
				})

				input.min = rule.min
				input.max = rule.max
				input.step = rule.increment

				inputSliders.push({ input, update, scaleName })
			}
		}

		const updateSliders = () => {
			if (!this.appearance) {
				return
			}

			for (const slider of inputSliders) {
				slider.input.value = this.appearance.scales[slider.scaleName]
				slider.update()
			}
		}

		getAvatarRules().then((rules) => {
			loadSliders(rules)
			updateSliders()
		})

		this.on("appearanceLoaded", updateSliders)

		const typeInput = req(typeSwitch, "input")
		const typeUpdate = () => {
			typeInput.checked = this.playerType === "R15"

			for (const input of findAll(bodyPopup, "input")) {
				input.toggleAttribute("disabled", !typeInput.checked)
			}
		}

		this.on("playerTypeChanged", typeUpdate)
		typeUpdate()

		on(typeInput, "change", () => {
			this.setPlayerType(typeInput.checked ? "R15" : "R6")
		})

		on(buttons, "click", ".btr-body-outfit-btn", (ev) => {
			const self = ev.currentTarget
			const target = self.dataset.outfit
			if (!target || self.classList.contains("selected")) {
				return
			}
			if (target === "bundle" && !this.bundleOutfitId) {
				return
			}

			this.selectOutfit(target)
		})

		const disableOrigThumbs = () => {
			setTimeout(() => {
				if (this.enabled) {
					const btn = find<HTMLElement>(document, "#AssetThumbnail .three-dee-animated-icon")
					if (btn && find(btn, ".icon-pause-fill, .icon-bigstop-fill")) {
						btn.click()
					}
				}
			}, 0)
		}

		ready(disableOrigThumbs)

		const hatsBtn = (this.hatsBtn = req(buttons, ".btr-hats-btn"))
		hatsBtn.classList.toggle("checked", this.outfitAccessoriesVisible)
		on(hatsBtn, "click", () => {
			this.setOutfitAccessoriesVisible(!this.outfitAccessoriesVisible)
		})

		const previewBtn = req(buttons, ".btr-preview-btn")

		this.on("enabled", () => {
			previewBtn.classList.add("checked")
			this.parent?.classList.add("btr-preview-active")
			this.parent?.classList.remove("btr-preview-inactive")

			disableOrigThumbs()
		})

		this.on("disabled", () => {
			previewBtn.classList.remove("checked")
			this.parent?.classList.remove("btr-preview-active")
			this.parent?.classList.add("btr-preview-inactive")
		})

		on(previewBtn, "click", () => this.setEnabled(!this.enabled))

		const animationChanged = () => {
			const playingAnim = this.getAnimation(this.playingAnim?.id)

			if (playingAnim && playingAnim.animType === "swim") {
				this.scene.avatarOffset.position.set(0, 0, 0.5)
				this.scene.avatarOffset.rotation.set(-Math.PI / 2, 0, 0)
			} else {
				this.scene.avatarOffset.position.set(0, 0, 0)
				this.scene.avatarOffset.rotation.set(0, 0, 0)
			}

			const anim = playingAnim || this.getAnimation(this.currentAnim || 0)

			const label = req(this.dropdown, "[data-bind='label']")
			label.textContent = !anim ? "" : anim.isBundleAnim ? "Emotes" : anim.name
			label.title = !anim ? "" : anim.isBundleAnim ? "" : anim.name

			if (this.hasBundleAnims) {
				for (const sel of findAll(this.bundleAnims, ".selected")) {
					sel.classList.remove("selected")
				}

				if (anim?.isBundleAnim) {
					for (const sel of anim.selections) {
						sel.classList.add("selected")
					}
				}

				this.animNameLabel.textContent = !anim ? "" : anim.name
			}
		}

		this.on("animationPlayed", animationChanged)
		this.on("animationStopped", animationChanged)
		this.on("currentAnimationChanged", animationChanged)

		this.addBundleAnimation(0, "NONE")
		this.initLoadState()
	}

	/** Loading, ready or error on the container, and a Retry in place of a blank canvas. */
	initLoadState() {
		const errorBox = html`<div
			class="btr-preview-error bg-surface-100 radius-medium padding-large"
			role="alert"
		>
			<span class="icon icon-regular-triangle-exclamation size-600 content-default"></span>
			<span class="text-body-medium content-default">Couldn't load the preview</span>
			<button
				type="button"
				class="${PREVIEW_BUTTON} bg-action-standard content-action-standard btr-preview-retry"
			>
				Retry
			</button>
		</div>`

		this.loadToken = 0

		const setState = (state: "loading" | "ready" | "error") => {
			this.container.dataset.btrState = state

			if (state === "error") {
				this.container.append(errorBox)
			} else {
				errorBox.remove()
			}
		}

		this.watchLoad = () => {
			const token = ++this.loadToken
			setState("loading")

			void this.waitForAppearance().then(() => {
				if (token === this.loadToken) {
					setState(this.hasFailedLoads() ? "error" : "ready")
				}
			})
		}

		this.on("loadFailed", () => {
			if (this.hasFailedLoads()) {
				this.loadToken++
				setState("error")
			}
		})

		// A lost context usually comes back by itself; only one that stays lost gets the Retry.
		this.scene.on("contextLost", () => {
			setTimeout(() => {
				if (this.scene.contextLost && !this.destroyed) {
					this.loadToken++
					setState("error")
				}
			}, CONTEXT_RESTORE_WAIT)
		})

		this.scene.on("contextRestored", () => {
			if (!this.destroyed && this.container.dataset.btrState === "error" && !this.hasFailedLoads()) {
				this.watchLoad()
			}
		})

		this.on("enabled", () => {
			if (this.container.dataset.btrState !== "ready") {
				this.watchLoad()
			}
		})

		this.on("appearanceLoaded", () => {
			if (this.enabled) {
				this.watchLoad()
			}
		})

		on(req(errorBox, ".btr-preview-retry"), "click", () => {
			if (this.scene.contextLost) {
				this.scene.rebuildRenderer()
			}

			this.retryFailed()
			this.watchLoad()
		})

		setState("loading")
	}

	/** For a page that moved on: stops drawing and frees the GPU. */
	destroy() {
		if (this.destroyed) {
			return
		}

		this.destroyed = true
		this.setEnabled(false)
		this.setVisible(false)
		this.avatar.disposeEffects()
		this.scene.dispose()

		if (window.scene === this.scene) {
			window.scene = null
		}
	}

	selectOutfit(target: any) {
		if (this.currentOutfit === target) {
			return
		}
		this.currentOutfit = target

		switch (target) {
			case "custom":
				break
			case "current":
				this.setOutfit(null)
				break
			case "bundle":
				this.setOutfit(this.bundleOutfitId, "Outfit")
				break
			case "default":
				this.setOutfit(1116516198, "Outfit")
				break
			default:
				if (target.startsWith("plr-")) {
					this.setOutfit(+target.slice(4), "Player")
				}
		}

		for (const btn of findAll(this.buttons, ".btr-body-outfit-btn.selected")) {
			btn.classList.remove("selected")
		}

		const button = find(this.buttons, `.btr-body-outfit-btn[data-outfit="${target}"]`)
		if (button) {
			button.classList.add("selected")
		}
	}

	override setOutfitAccessoriesVisible(bool: boolean) {
		super.setOutfitAccessoriesVisible(bool)
		this.hatsBtn.classList.toggle("checked", this.outfitAccessoriesVisible)
	}

	setParent(parent: HTMLElement | null) {
		if (!parent) {
			parent = null
		}
		if (this.parent === parent) {
			return
		}

		this.parent?.classList.remove("btr-preview-active")
		this.parent?.classList.remove("btr-preview-inactive")

		this.parent = parent
		this.updateParent()
	}

	setVisible(bool: boolean) {
		if (this.isVisible === !!bool) {
			return
		}
		this.isVisible = !!bool

		this.updateParent()
	}

	updateParent() {
		if (this.isVisible) {
			this.parent?.classList.toggle("btr-preview-active", this.enabled)
			this.parent?.classList.toggle("btr-preview-inactive", !this.enabled)
			this.parent?.prepend(this.container)
		} else {
			this.parent?.classList.remove("btr-preview-active")
			this.parent?.classList.remove("btr-preview-inactive")
			this.container.remove()
		}
	}

	setBundleOutfit(outfitId: any) {
		this.bundleOutfitId = outfitId

		const bundleOutfitBtn = req(this.buttons, `.btr-body-outfit-btn[data-outfit="bundle"]`)

		if (outfitId) {
			bundleOutfitBtn.style.display = ""
			req(bundleOutfitBtn, "img").src = ``

			const url = `https://thumbnails.roblox.com/v1/users/outfits?userOutfitIds=${outfitId}&size=150x150&format=Png&isCircular=false`
			fetch(url).then(async (resp) => {
				const result = (await resp.json()).data[0]

				if (result && result.imageUrl) {
					req(bundleOutfitBtn, "img").src = result.imageUrl
				}
			})
		} else {
			bundleOutfitBtn.style.display = "none"
		}
	}

	getAnimation(animId: any) {
		return this.animMap[animId]
	}

	updateAnimButtons() {
		let numDropdownAnims = this.dropdownMenu.children.length
		let numBundleAnims = Object.values(this.animMap).filter(
			(x: any) => x.isBundleAnim && x.assetId !== 0,
		).length

		if (numDropdownAnims + numBundleAnims >= 2) {
			if (!this.hasBundleAnims && numBundleAnims > 0) {
				this.hasBundleAnims = true

				this.bundleAnims.style.display = ""
				this.animNameLabel.textContent =
					(Object.values(this.animMap) as any[]).find((x: any) => x.assetId === this.currentAnim)
						?.name || ""

				this.scene.cameraOffset.y -= 1
			}

			if (!this.hasDropdown && numDropdownAnims > 0) {
				this.hasDropdown = true
				this.dropdown.style.display = ""
			}
		} else {
			this.animNameLabel.textContent = ""

			if (this.hasBundleAnims) {
				this.hasBundleAnims = false
				this.bundleAnims.style.display = "none"

				this.scene.cameraOffset.y += 1
			}

			if (this.hasDropdown) {
				this.hasDropdown = false
				this.dropdown.style.display = "none"
			}
		}
	}

	addAnimation(assetId: number, name: string) {
		const anims = Object.values(this.animMap).map((x: any) => x.name)

		if (anims.includes(name)) {
			for (let i = 2; i < Infinity; i++) {
				const newName = `${name} (${i})`

				if (!anims.includes(newName)) {
					name = newName
					break
				}
			}
		}

		const anim: Record<string, any> = (this.animMap[assetId] = { assetId })
		anim.name = name

		const btn = html`<li>
			<a title="${anim.name}" style="text-overflow:ellipsis;overflow:hidden">${anim.name}</a>
		</li>`
		on(btn, "click", () => this.playAnimation(anim.assetId))

		this.dropdownMenu.append(btn)
		this.updateAnimButtons()

		return anim
	}

	removeBundleAnimations(animType: string) {
		for (const anim of Object.values(this.animMap).filter((x: any) => x.animType === animType) as any[]) {
			delete this.animMap[anim.assetId]

			if (anim.isAlt) {
				anim.btn.remove()
			} else {
				anim.btn.setAttribute("disabled", "")
				off(anim.btn, "click", anim.onclick)
			}
		}
	}

	addBundleAnimation(assetId: any, animType?: any, assetName?: any) {
		let bundleType = animType
		let isAlt = false
		let altText

		if (animType === "pose") {
			isAlt = true
			altText = "POSE"
			bundleType = "idle"
		} else if (animType === "swimidle") {
			isAlt = true
			altText = "IDLE"
			bundleType = "swim"
		} else if (animType === "NONE") {
			isAlt = true
			altText = "NONE"
			bundleType = "idle"
		}

		const root = find(this.bundleAnims, `.btr-bundle-btn[data-anim="${bundleType}"]`)
		if (!root) {
			this.addAnimation(assetId, bundleType)
			return
		}

		let btn = root

		if (!isAlt && !root.hasAttribute("disabled")) {
			isAlt = true
			altText = "ALT"
		}

		const anim = <Record<string, any>>{
			assetId: assetId,
			name: assetName,
			animType: animType,
			altText: altText,
			isAlt: isAlt,
			isBundleAnim: true,
			selections: [root],
		}

		this.animMap[anim.assetId] = anim

		if (isAlt) {
			const alts = (this.bundleAlts[bundleType] = this.bundleAlts[bundleType] || { list: [] })

			if (!alts.cont) {
				alts.cont = html`<div class="btr-bundle-alt-container"></div>`
				root.prepend(alts.cont)
			}

			btn = html`<div class="btr-bundle-btn-alt btn-control-xs">${anim.altText}</div>`
			alts.cont.prepend(btn)

			if (btn.nextElementSibling?.textContent === "NONE") {
				// keep NONE as topmost
				btn.nextElementSibling.after(btn)
			}

			anim.selections.push(alts.cont, btn)
		} else {
			btn.removeAttribute("disabled")
		}

		anim.btn = btn

		anim.onclick = (ev: Event) => {
			if (anim.assetId) {
				this.playAnimation(anim.assetId)
			} else {
				this.stopAnimation()
			}

			ev.stopImmediatePropagation()
			ev.preventDefault()
		}

		on(anim.btn, "click", anim.onclick)
		this.updateAnimButtons()

		return anim
	}
}

export const HoverPreview = (() => {
	const invalidThumbnails = [
		`https://t1.rbxcdn.com/2a8edb4fb90f669af867371f927e4b46`,
		`https://t4.rbxcdn.com/6aa6eb3c8680be7c47f1122f4fb9ebf2`,
	]

	const ClothingParts: Record<string, string[]> = {
		shirt: [
			"LowerTorso",
			"UpperTorso",
			"Torso",
			"LeftUpperArm",
			"LeftLowerArm",
			"LeftHand",
			"LeftArm",
			"RightUpperArm",
			"RightLowerArm",
			"RightHand",
			"RightArm",
		],
		pants: [
			"LowerTorso",
			"UpperTorso",
			"Torso",
			"LeftUpperLeg",
			"LeftLowerLeg",
			"LeftFoot",
			"LeftLeg",
			"RightUpperLeg",
			"RightLowerLeg",
			"RightFoot",
			"RightLeg",
		],
		tshirt: ["LowerTorso", "UpperTorso", "Torso"],
		face: ["Head"],
	}

	const isPreviewableType = (assetTypeId: number) =>
		WearableAssetTypeIds.includes(assetTypeId) || AnimationPreviewAssetTypeIds.includes(assetTypeId)

	const frontCameraRotation = [0.15, 0.25, 0]
	const backCameraRotation = [0.15, 2.89, 0]

	const lastPreviewedAssets: any[] = []
	const invalidAssets: Record<string, any> = {}
	let preview: any
	let debounceCounter = 0
	let currentTarget: any

	const setCameraDir = (cameraDir: any) => {
		if (cameraDir === "Back") {
			preview.scene.cameraRotation.set(...backCameraRotation)
		} else {
			preview.scene.cameraRotation.set(...frontCameraRotation)
		}
	}

	const updatePreviewCamera = () => {
		const addedObjects = new Set<THREE.Object3D>()
		let cameraDir

		for (const asset of lastPreviewedAssets) {
			const state = asset.get(preview.avatar.playerType)
			if (!state) {
				continue
			}

			for (const acc of state.accessories) {
				if (!acc.obj) {
					continue
				}

				if (acc.wrapLayer && preview.scene.avatar.layeredCurrentRequest) {
					continue
				}

				addedObjects.add(acc.obj)

				if (acc.attachment?.name?.endsWith("BackAttachment")) {
					if (!cameraDir) {
						cameraDir = "Back"
					}
				} else {
					cameraDir = "Front"
				}
			}

			for (const bp of state.bodyparts) {
				const part = preview.avatar.parts[bp.target]

				if (part?.isMesh) {
					addedObjects.add(part)
					cameraDir = "Front"
				}
			}

			for (const clothing of state.clothing) {
				const parts = ClothingParts[clothing.target]

				if (parts) {
					for (const partName of parts) {
						const part = preview.avatar.parts[partName]

						if (part?.isMesh) {
							addedObjects.add(part)
						}
					}
				}
			}
		}

		if (!addedObjects.size) {
			addedObjects.add(preview.avatar.root)
		}

		const box = new THREE.Box3()
		const tempVector = new THREE.Vector3()

		const expandBox = () => {
			preview.avatar.root.updateWorldMatrix(true, true)

			const expandBy = (object: THREE.Object3D) => {
				if (
					object instanceof THREE.Mesh &&
					object.geometry instanceof THREE.BufferGeometry &&
					object.geometry.getAttribute("position")
				) {
					const position = object.geometry.getAttribute("position")

					for (let i = 0; i < position.count; i++) {
						tempVector.fromBufferAttribute(position, i)

						// Rigid parts are SkinnedMesh with no skinning attributes, which applyBoneTransform reads.
						if (
							object instanceof THREE.SkinnedMesh &&
							object.isSkinnedMesh &&
							object.geometry.getAttribute("skinIndex")
						) {
							object.applyBoneTransform(i, tempVector)
						}

						tempVector.applyMatrix4(object.matrixWorld)

						box.expandByPoint(tempVector)
					}
				}

				for (const child of object.children) {
					expandBy(child)
				}
			}

			for (const object of addedObjects) {
				expandBy(object)
			}
		}

		preview.scene.avatar.animationsDisabled = true
		preview.scene.update()
		preview.scene.avatar.animationsDisabled = false

		expandBox()

		preview.scene.cameraFocus.copy(box.max).add(box.min).multiplyScalar(0.5)
		preview.scene.cameraZoom = Math.max(2.5, box.max.clone().sub(box.min).length() * 0.9)

		setCameraDir(cameraDir || "Front")
	}

	const initPreview = () => {
		preview = window.preview = new AvatarPreviewer() as any

		preview.avatar.on("layeredRequestStateChanged", () => {
			if (preview.container.parentNode) {
				updatePreviewCamera()
			}
		})

		preview.container.style.pointerEvents = "none"

		preview.scene.cameraControlsEnabled = false
		preview.scene.cameraSlideEnabled = false
		preview.scene.cameraSlide = 0
		preview.scene.cameraRotation.set(...frontCameraRotation)

		const rotBtn = html`<span class="btr-hover-preview-camera-rotate"></span>`
		preview.container.append(rotBtn)

		on(rotBtn, "mousedown", (ev) => {
			if (ev.button !== 0) {
				return
			}
			let reqId: number | undefined
			let last: number | undefined

			const update = (time: number) => {
				const elapsed = time - (last || time)
				last = time

				preview.scene.cameraRotation.y += elapsed / 1e3
				reqId = requestAnimationFrame(update)
			}

			reqId = requestAnimationFrame(update)

			const mouseup = (ev: Event) => {
				if ((ev as MouseEvent).button !== 0) {
					return
				}
				ev.preventDefault()
				ev.stopImmediatePropagation()

				off(document.documentElement, "mouseup", mouseup)
				on(
					document.documentElement,
					"click",
					(ev) => {
						// ignore next click event
						ev.preventDefault()
						ev.stopImmediatePropagation()
					},
					{ once: true, capture: true },
				)

				if (reqId !== undefined) {
					cancelAnimationFrame(reqId)
				}
			}

			on(document.documentElement, "mouseup", mouseup)

			ev.preventDefault()
			ev.stopImmediatePropagation()
		})
	}

	const clearTarget = () => {
		currentTarget = null
		debounceCounter++

		if (preview) {
			preview.setEnabled(false)

			preview.container.parentNode?.classList.remove("btr-preview-container-parent")
			preview.container.remove()

			while (lastPreviewedAssets.length) {
				lastPreviewedAssets.pop().remove()
			}
		}
	}

	// Builds the viewer's avatar while idle, as that takes seconds on a cold cache.
	let warmUpScheduled = false

	const scheduleWarmUp = () => {
		if (warmUpScheduled) {
			return
		}
		warmUpScheduled = true

		const warmUp = async () => {
			if (preview || SETTINGS.get("general.hoverPreviewMode") === "never") {
				return
			}

			initPreview()
			preview.setEnabled(true)

			await preview.waitForAppearance()

			// A hover that started meanwhile owns the preview now.
			if (!currentTarget) {
				preview.setEnabled(false)
			}
		}

		if (typeof requestIdleCallback === "function") {
			requestIdleCallback(() => void warmUp(), { timeout: 3000 })
		} else {
			setTimeout(() => void warmUp(), 1000)
		}
	}

	return {
		// Warming is opt in: it is seconds of work in a process every Roblox tab shares.
		register(selector: string, thumbContSelector: string, warm = false) {
			if (warm && window.parent === window) {
				scheduleWarmUp()
			}

			on(document, "mouseover", `${selector} ${thumbContSelector}`, async (ev) => {
				// Checked per event, as the delegated listener can't be detached.
				if (SETTINGS.get("general.hoverPreviewMode") === "never") {
					return
				}

				const thumbCont = ev.currentTarget

				const self = thumbCont.closest(selector)
				if (!self || currentTarget === self) {
					return
				}

				const anchor = req<HTMLAnchorElement>(
					self,
					`a[href*="/catalog/"],a[href*="/library/"],a[href*="/bundles/"]`,
				)
				if (!anchor) {
					return
				}

				const assetId = parseInt(
					anchor.href.replace(/^.*\/(?:bundles|catalog|library)\/(\d+)\/?.*$/, "$1"),
					10,
				)
				if (!Number.isSafeInteger(assetId)) {
					return
				}

				clearTarget()
				if (invalidAssets[assetId]) {
					return
				}

				const img = find(thumbCont, "img")
				if (img && invalidThumbnails.includes((img as HTMLImageElement).src)) {
					return
				}

				const isLibraryItem = anchor.href.includes("/library/")

				const debounce = ++debounceCounter
				currentTarget = self

				const mouseLeave = () => {
					thumbCont.classList.remove("btr-preview-loading")

					if (currentTarget === self) {
						clearTarget()
					}
				}

				thumbCont.addEventListener("mouseleave", mouseLeave, { once: true })

				const isBundle = anchor.href.includes("/bundles/")
				let targetOutfitId: any
				let playingAnimId: any

				// Never marks the item invalid: an empty result is as likely a rate limit.
				const finalizeLoad = () => {
					if (debounceCounter !== debounce) {
						return
					}

					if (!lastPreviewedAssets.length && !playingAnimId) {
						thumbCont.classList.remove("btr-preview-loading")
						clearTarget()
						return
					}

					preview.setOutfit(targetOutfitId, "Outfit")
					preview.initPlayerTypeFromPlayingAnimation = true

					if (preview.appearance) {
						preview.setPlayerType(preview.appearance.playerAvatarType)
					}

					if (playingAnimId) {
						preview.playAnimation(playingAnimId)
					} else {
						preview.loadDefaultAnimation()
					}

					preview.waitForAppearance().then(() => {
						if (debounceCounter !== debounce) {
							return
						}
						thumbCont.classList.remove("btr-preview-loading")

						if (!playingAnimId) {
							const didSomethingChange = lastPreviewedAssets.find((asset) => !asset.isEmpty())

							if (!didSomethingChange) {
								clearTarget()
								return
							}
						}

						updatePreviewCamera()

						thumbCont.append(preview.container)
						thumbCont.classList.add("btr-preview-container-parent")
					})
				}

				const addAssetPreview = (assetId: any, assetTypeId?: any, meta?: any) => {
					if (!preview) {
						initPreview()
					}

					if (assetTypeId === 24) {
						playingAnimId = assetId
					} else {
						const asset = preview.addAssetPreview(assetId, assetTypeId, meta)
						if (!asset) {
							return
						}

						lastPreviewedAssets.push(asset)
					}

					if (isLibraryItem) {
						thumbCont.classList.add("btr-preview-loading")
					}

					preview.setEnabled(true)
				}

				const addItems = async (items: any[]) => {
					if (debounceCounter !== debounce) {
						return
					}

					const outfit = items.find((x: any) => x?.outfitType === "Avatar")
					if (outfit) {
						targetOutfitId = outfit.id
					}

					let curAnim
					for (const item of items) {
						if (!item || item.outfitType) {
							continue
						}

						if (WearableAssetTypeIds.includes(item.AssetTypeId)) {
							addAssetPreview(
								item.AssetId,
								item.AssetTypeId,
								outfit?.assets.find((x: any) => x.id === item.AssetId)?.meta,
							)
						} else if (AnimationPreviewAssetTypeIds.includes(item.AssetTypeId)) {
							if (
								!curAnim ||
								item.AssetTypeId === 61 ||
								(item.AssetTypeId === 51 && curAnim.AssetTypeId !== 61)
							) {
								curAnim = item
							}
						}
					}

					if (curAnim) {
						if (curAnim.AssetTypeId === 24) {
							// Animation
							addAssetPreview(curAnim.AssetId, 24)
						} else if (curAnim.AssetTypeId === 61) {
							// EmoteAnimation
							const model = await AssetCache.loadModel(curAnim.AssetId)
							if (debounceCounter !== debounce) {
								return
							}

							const anim = model.find((x: any) => x.ClassName === "Animation")
							const animId = anim && AssetCache.getAssetIdFromUrl(anim.AnimationId)

							if (animId) {
								addAssetPreview(animId, 24)
							}
						} else {
							const model = await AssetCache.loadModel(curAnim.AssetId)
							if (debounceCounter !== debounce) {
								return
							}

							const folder = model.find(
								(x: any) => x.Name === "R15Anim" && x.ClassName === "Folder",
							)
							const group =
								folder &&
								(folder.Children.find((x: any) => x.Name.toLowerCase().includes("idle")) ||
									folder.Children[0])
							const anim =
								group &&
								group.Children.map((x: any) => ({
									id: AssetCache.getAssetIdFromUrl(x.AnimationId),
									weight: (x.Children.length && x.Children[0].Value) || 0,
								}))
									.filter((x: any) => x.id)
									.reduce((prev: any, cur: any) =>
										!prev || cur.weight > prev.weight ? cur : prev,
									)

							if (anim) {
								addAssetPreview(anim.id, 24)
							}
						}
					}

					finalizeLoad()
				}

				// Leaves the card as it was, so the next hover tries again.
				const giveUp = () => {
					if (debounceCounter === debounce) {
						thumbCont.classList.remove("btr-preview-loading")
						clearTarget()
					}
				}

				if (isBundle) {
					if (!isLibraryItem) {
						thumbCont.classList.add("btr-preview-loading")
					}

					let items: any[]

					try {
						const details = await RobloxApi.catalog.getBundleDetails(assetId)
						const promises: any[] = []

						// A part that fails is left out, so the rest of the bundle still previews.
						for (const item of details.items) {
							if (item.type === "Asset") {
								promises.push(
									AssetCache.resolveAsset(item.id).then(
										(assetRequest: any) => ({
											AssetId: item.id,
											AssetTypeId: assetRequest.assetTypeId,
										}),
										() => null,
									),
								)
							} else if (item.type === "UserOutfit") {
								promises.push(RobloxApi.avatar.getOutfitDetails(item.id).catch(() => null))
							}
						}

						items = await Promise.all(promises)
					} catch {
						return giveUp()
					}

					addItems(items)
				} else {
					const info = await AssetCache.resolveAsset(assetId).then(
						(assetRequest: any) => ({ AssetId: assetId, AssetTypeId: assetRequest.assetTypeId }),
						() => null,
					)

					if (debounceCounter !== debounce) {
						return
					}

					if (!info) {
						return giveUp()
					}

					// Gear, avatar backgrounds and the like have nothing to put on the avatar.
					if (!isPreviewableType(info.AssetTypeId)) {
						invalidAssets[assetId] = true
						return giveUp()
					}

					if (!isLibraryItem) {
						thumbCont.classList.add("btr-preview-loading")
					}

					addItems([info])
				}
			})
		},
	}
})()
