import * as THREE from "three"
import { html } from "@/dom/html"
import { delay, must, ready } from "@/util"
import { SETTINGS } from "@/platform/settings"
import { AssetCache } from "@/engine/AssetCache"
import { bundleDetails, thumbnails } from "@/api/cache"
import { api, orNull } from "@/api"
import type { AvatarAppearance, AvatarRules, AvatarScales } from "@/api/endpoints/avatar"
import { RBXScene } from "@/engine/Scene"
import { RBXAvatar } from "@/engine/Avatar/Avatar"
import { RBXAvatarRigs } from "@/engine/Avatar/AvatarRigs"
import { AssetType } from "@/engine/Constants"
import {
	AccessoryAssetTypeIds,
	AnimationPreviewAssetTypeIds,
	LayeredClothingAssetTypeIds,
	WearableAssetTypeIds,
} from "@/engine/assetTypes"
import { loggedInUserPromise } from "@/runtime/user"
import { defaultClothingOf, type DefaultClothing } from "@/engine/Avatar/defaultClothing"
import { find, findAll, req } from "@/dom/query"
import { EventEmitter } from "@/engine/EventEmitter"
import { isOneOf } from "@/platform/pageInput"
import { on, off } from "@/dom/events"
import { menu, menuItem, type Menu } from "@/ui/menu"
import { onOutsidePress } from "@/ui/layers"
import type { RBXInstance } from "@/engine/Parser/ModelParser"
import { isMesh, isSkinnedMesh } from "@/engine/meshes"
import { type BundleId, toBundleId, toUserId, type UserId } from "@/api/ids"

type AvatarScene = InstanceType<typeof RBXScene.AvatarScene>
type Avatar = AvatarScene["avatar"]
type AvatarAsset = NonNullable<ReturnType<Avatar["addAsset"]>>
type AssetMeta = Parameters<Avatar["addAsset"]>[2]
type AnimationData = NonNullable<Awaited<ReturnType<typeof AssetCache.loadAnimation>>>
type AnimationTrack = ReturnType<Avatar["animator"]["play"]>

/** Animation ids are numbers here, but strings when read from a model's AnimationId. */
type AnimId = number | string
type PlayerType = "R6" | "R15"
type OutfitType = "Outfit" | "Player"
type OutfitArgs = [outfitId?: number | null | undefined, outfitType?: OutfitType | undefined]

const outfitKey = ([outfitId, outfitType]: OutfitArgs = []) =>
	outfitId && outfitType ? `${outfitType}:${outfitId}` : "current"
type OutfitChoice = "custom" | "current" | "bundle" | "default" | `plr-${string}`

const SCALE_NAMES = ["height", "width", "head", "depth", "proportion", "bodyType"] as const
type ScaleName = (typeof SCALE_NAMES)[number]
type Scales = AvatarScales

/** Roblox's own defaults, for an answer that leaves its scales out. */
const DEFAULT_SCALES: Scales = { height: 1, width: 1, head: 1, depth: 1, proportion: 0, bodyType: 0 }

interface Appearance extends Omit<AvatarAppearance, "bodyColor3s" | "scale" | "scales"> {
	scales: Scales
	bodyColors: Record<string, string>
	defaultClothing?: DefaultClothing | null
}

/** A bundle's whole-avatar outfit. */
type AvatarOutfit = AvatarAppearance

interface ItemRef {
	AssetId: number
	AssetTypeId: number | undefined
}

interface PlayingAnim {
	id: AnimId
	data: AnimationData
	track?: AnimationTrack
	fadeSwitch?: number
}

interface PreviewAnimation {
	assetId: AnimId
	name: string
	isBundleAnim?: false
}

interface BundleAnimation {
	assetId: AnimId
	name?: string | undefined
	animType: string
	altText?: string | undefined
	isAlt: boolean
	isBundleAnim: true
	selections: HTMLElement[]
	btn: HTMLElement
	onclick: (ev: Event) => void
}

type AnyAnimation = PreviewAnimation | BundleAnimation

const outfitCache: Record<string, Promise<unknown> | undefined> = {}
// Waits before each new try at an avatar or outfit lookup.
const LOOKUP_RETRY_DELAYS = [1000, 3000]

/** Only a good answer is kept. A failed one is tried again, and again on the next call. */
const keepIfGood = <T>(key: string, load: () => Promise<T | null>): Promise<T> => {
	let cached = outfitCache[key] as Promise<T> | undefined

	if (!cached) {
		const tryFetch = async (tries: number): Promise<T> => {
			const data = await load().catch(() => null)

			if (data !== null) {
				return data
			}

			const wait = LOOKUP_RETRY_DELAYS[tries]

			if (wait === undefined) {
				throw new Error(`Could not load ${key}`)
			}

			await delay(wait)
			return tryFetch(tries + 1)
		}

		const promise = tryFetch(0)
		outfitCache[key] = cached = promise
		promise.catch(() => {
			if (outfitCache[key] === promise) {
				delete outfitCache[key]
			}
		})
	}

	return cached
}

const isAvatarOutfit = (data: AvatarAppearance | null): data is AvatarOutfit => data?.outfitType === "Avatar"

const isScaleName = (name: string | undefined): name is ScaleName => isOneOf(name, SCALE_NAMES)

const isOutfitChoice = (target: string): target is OutfitChoice =>
	["custom", "current", "bundle", "default"].includes(target) || target.startsWith("plr-")

const isBundleAnimation = (anim: AnyAnimation): anim is BundleAnimation => !!anim.isBundleAnim

function getAvatarRules() {
	return keepIfGood("rules", () => api.avatar.rules())
}

function solveBodyColors(bodyColor3s: Record<string, string>) {
	const bodyColors: Record<string, string> = {}

	for (const [name, value] of Object.entries(bodyColor3s)) {
		const key = name.slice(0, -6)
		bodyColors[key] = `#${value}`
	}

	return bodyColors
}

function getOutfitData(id: number): Promise<Appearance> {
	return keepIfGood(`outfit${id}`, () => api.avatar.outfit({ outfitId: id })).then(
		({ scale, scales, bodyColor3s, ...data }) => ({
			...data,
			scales: scale ?? scales ?? DEFAULT_SCALES,
			bodyColors: solveBodyColors(bodyColor3s),
		}),
	)
}

// Widths whose half-hundredth depth Roblox rounds down. Every other one it rounds up.
const DEPTH_ROUNDS_DOWN = new Set([77, 79, 89, 93])

/** The depth Roblox draws an avatar at, whatever depth it stores. It is halfway from its width to 1, to the hundredth. */
const avatarDepth = (width: number) => {
	const doubled = 100 + Math.round(width * 100)

	if (doubled % 2 === 0) {
		return doubled / 200
	}

	return (DEPTH_ROUNDS_DOWN.has(doubled - 100) ? doubled - 1 : doubled + 1) / 200
}

/** The avatar answers carry `scales` already. Saved outfits keep their stored depth, avatars don't. */
const withBodyColors = ({ bodyColor3s, scales = DEFAULT_SCALES, ...data }: AvatarAppearance): Appearance => ({
	...data,
	scales: { ...scales, depth: avatarDepth(scales.width) },
	bodyColors: solveBodyColors(bodyColor3s),
})

/** Roblox's default shirt and pants for a user's avatar. Saved outfits' pictures don't get them. */
async function withDefaultClothing(data: Appearance, userId: UserId): Promise<Appearance> {
	const rules = await getAvatarRules().catch(() => null)
	const lists = rules?.defaultClothingAssetLists
	const minDifference = rules?.minimumDeltaEBodyColorDifference

	if (!lists || minDifference === undefined) {
		return data
	}

	const defaultClothing = defaultClothingOf(
		{
			shirts: lists.defaultShirtAssetIds,
			pants: lists.defaultPantAssetIds,
			minDifference,
		},
		userId,
	)

	return { ...data, defaultClothing }
}

function getPlayerAppearance(userId: UserId) {
	return keepIfGood(`user${userId}`, () => api.avatar.ofUser({ userId }))
		.then(withBodyColors)
		.then((data) => withDefaultClothing(data, userId))
}

/** The checked look and its state for screen readers, together. */
const setPressed = (button: HTMLElement, pressed: boolean) => {
	button.classList.toggle("checked", pressed)
	button.setAttribute("aria-pressed", String(pressed))
}

/** The look Roblox gives a new account. */
const DEFAULT_OUTFIT_ID = 1116516198

function getCurrentAppearance() {
	return keepIfGood("current", () => api.avatar.current()).then(
		async (data) => withDefaultClothing(withBodyColors(data), await loggedInUserPromise),
		// Signed out or refused: the default look still shows the item.
		() => getOutfitData(DEFAULT_OUTFIT_ID),
	)
}

const getAppearance = (...[outfitId, outfitType]: OutfitArgs): Promise<Appearance> => {
	if (outfitType === "Outfit" && outfitId) {
		return getOutfitData(outfitId)
	}

	return outfitType === "Player" && outfitId
		? getPlayerAppearance(toUserId(outfitId))
		: getCurrentAppearance()
}

const PREVIEW_BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-medium height-1000 padding-x-medium"

const CONTEXT_RESTORE_WAIT = 3000
/** The longest Roblox's thumbnail stays over an avatar that is still loading, in ms. */
const SHOW_PATIENCE = 4000

const SkippableAssetTypes = [...AnimationPreviewAssetTypeIds, AssetType.MoodAnimation]

const R15Anims = [507766388, 507766951, 507766666] as const
const R6Anims = [180435571, 180435792] as const

const isIn = (list: readonly AnimId[], id: AnimId) => list.includes(id)

/** Downloads and reads the files of a look, so that showing it soon after only has to draw. */
export const preloadLook = async (id: number, type: OutfitType): Promise<void> => {
	const { assets, playerAvatarType } = await getAppearance(id, type)
	const avatar = new RBXAvatar.Avatar()

	for (const { id, assetType, meta } of assets) {
		if (!SkippableAssetTypes.includes(assetType.id)) {
			avatar.addAsset(id, assetType.id, meta).load(playerAvatarType)
		}
	}

	await Promise.all([
		RBXAvatarRigs.load(),
		AssetCache.loadAnimation(playerAvatarType === "R15" ? R15Anims[0] : R6Anims[0]),
	])
}

const R6AnimParts = ["Torso", "Left Arm", "Right Arm", "Left Leg", "Right Leg"]

// declare, as ES2022 fields would emit and reset what the constructors set.
export class AvatarPreviewer extends EventEmitter {
	declare enabled: boolean
	declare initialized: boolean
	declare scene: AvatarScene
	declare avatar: Avatar
	declare container: HTMLElement
	declare outfitAssets: Set<AvatarAsset>
	declare previewAssets: Set<AvatarAsset>
	declare autoLoadPlayerType: boolean
	declare defaultAnimationsDisabled: boolean
	declare initPlayerTypeFromPlayingAnimation: boolean
	declare outfitAccessoriesVisible: boolean
	declare wearingLimits: Record<number, number> | null
	declare outfitLoaded: boolean
	declare shouldLoadOutfit?: OutfitArgs | null
	declare outfitDebounce?: number | null
	declare outfitFailed?: boolean
	declare lastOutfitArgs?: OutfitArgs
	declare appearance: Appearance | null
	declare playerType: PlayerType | null
	declare currentAnim: AnimId | null
	declare loadingAnim: AnimId | null
	declare playingAnim: PlayingAnim | null
	declare animationFailedId?: AnimId | null
	declare canStopAnimationIfAutoSkin?: boolean | null
	/** Set by the item page when the item is an animation, so its failure counts. */
	declare previewsAnimations?: boolean

	constructor(
		opts: {
			autoLoadPlayerType?: boolean
			defaultAnimationsDisabled?: boolean
			sharedRenderer?: THREE.WebGLRenderer | undefined
		} = {},
	) {
		super()

		this.enabled = false
		this.initialized = false

		this.scene = new RBXScene.AvatarScene(opts.sharedRenderer)
		this.avatar = this.scene.avatar

		this.container = html`<div class="btr-preview-container"></div>`
		this.container.append(this.scene.canvas)

		this.outfitAssets = new Set()
		this.previewAssets = new Set()

		this.autoLoadPlayerType = "autoLoadPlayerType" in opts ? !!opts.autoLoadPlayerType : true
		this.defaultAnimationsDisabled = !!opts.defaultAnimationsDisabled
		this.initPlayerTypeFromPlayingAnimation = false
		this.outfitAccessoriesVisible = true

		// Max worn per accessory type, from Roblox's avatar rules.
		this.wearingLimits = null
		void getAvatarRules()
			.then((rules) => {
				this.wearingLimits = Object.fromEntries(
					(rules.wearableAssetTypes ?? []).map((x) => [x.id, x.maxNumber]),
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

		this.avatar.on("layeredRequestStateChanged", (state: unknown) => {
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
				this._loadOutfit(...(this.shouldLoadOutfit ?? []))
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

			this.syncDrawing()
			this.trigger("enabled")
		} else {
			this.syncDrawing()
			this.trigger("disabled")
		}
	}

	shouldDraw() {
		return this.enabled
	}

	syncDrawing() {
		if (this.shouldDraw()) {
			this.scene.start()
		} else {
			this.scene.stop()
		}
	}

	setPlayerType(playerType: PlayerType) {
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

	// Like Roblox's try-on, frees single-item slots (hair, face...). Hats are left alone.
	updateOutfitAccessories() {
		const previewed = new Set<number>()

		for (const asset of this.previewAssets) {
			previewed.add(asset.assetTypeId)
		}

		for (const asset of this.outfitAssets) {
			const type = asset.assetTypeId
			if (!AccessoryAssetTypeIds.includes(type) && type !== AssetType.Gear) {
				continue
			}

			const replaced = previewed.has(type) && this.wearingLimits?.[type] === 1
			asset.setEnabled(this.outfitAccessoriesVisible && !replaced)
		}
	}

	setOutfit(outfitId: number | null | undefined, outfitType?: OutfitType, reload = false) {
		const key = outfitKey([outfitId, outfitType])
		const pending = this.shouldLoadOutfit ?? (this.outfitDebounce != null ? this.lastOutfitArgs : null)
		const same = pending
			? outfitKey(pending) === key
			: this.outfitLoaded && outfitKey(this.lastOutfitArgs) === key

		if (same && !reload) {
			return
		}

		this.outfitLoaded = false

		if (this.enabled) {
			this._loadOutfit(outfitId, outfitType)
		} else {
			this.shouldLoadOutfit = [outfitId, outfitType]
		}
	}

	_loadOutfit(...args: OutfitArgs) {
		const debounce = performance.now()

		this.outfitDebounce = debounce
		delete this.shouldLoadOutfit
		const outfitPromise = getAppearance(...args)

		this.outfitFailed = false
		this.lastOutfitArgs = args

		void outfitPromise.then(
			(result) => {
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

	retryFailed() {
		this.avatar.retryBase()
		this.avatar.retryLayered()

		if (this.outfitFailed) {
			this._loadOutfit(...(this.lastOutfitArgs ?? []))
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
		if (this.avatar.baseFailed || this.outfitFailed || this.avatar.layeredFitFailed) {
			return true
		}

		if (this.previewsAnimations && this.animationFailedId) {
			return true
		}

		for (const asset of this.previewAssets) {
			if (asset.hasFailed(this.playerType ?? undefined)) {
				return true
			}
		}

		return false
	}

	onOutfitLoaded(data: Appearance) {
		this.appearance = structuredClone(data)

		this.avatar.setScales(data.scales)
		this.avatar.setBodyColors(data.bodyColors)
		this.avatar.setDefaultClothing(data.defaultClothing ?? null)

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

		const mood = data.assets.find((x) => x.assetType.id === AssetType.MoodAnimation)
		this.avatar.face.setMood("outfit", mood?.id ?? null)

		const idle = data.assets.find((x) => x.assetType.id === AssetType.IdleAnimation)
		this.avatar.idleAnimation = idle?.id ?? null
		this.avatar.updateToolHold()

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
		const promises: Promise<unknown>[] = []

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

	addAsset(assetId: number, assetTypeId: number, meta: AssetMeta) {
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

	addAssetPreview(assetId: number, assetTypeId: number, meta?: AssetMeta) {
		if (LayeredClothingAssetTypeIds.includes(assetTypeId)) {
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

	loadAnimation(assetId: AnimId, fadeIn?: number) {
		this.loadingAnim = assetId

		void AssetCache.loadAnimation(assetId, (data) => {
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
				const { track, fadeSwitch } = this.playingAnim
				if (track) {
					this.scene.avatar.animator.stop(track, fadeSwitch)
				}
				this.playingAnim = null
			}

			this.loadingAnim = null
			const playing: PlayingAnim = (this.playingAnim = { id: assetId, data: data })

			playing.track = this.scene.avatar.animator.play(data, {
				fadeIn: fadeIn ?? 0,
				loop: true,
				...(!this.currentAnim && {
					onloop: () => {
						const current = this.playingAnim
						if (this.loadingAnim || !current) {
							return
						}
						let animId: AnimId | undefined

						if (isIn(R15Anims, current.id)) {
							const roll = Math.random()
							animId = roll < 9 / 11 ? R15Anims[0] : roll < 10 / 11 ? R15Anims[1] : R15Anims[2]
						} else if (isIn(R6Anims, current.id)) {
							const roll = Math.random()
							animId = roll < 9 / 10 ? R6Anims[0] : R6Anims[1]
						}

						if (animId && animId !== current.id) {
							current.fadeSwitch = 0.15
							this.loadAnimation(animId, 0.15)
						}
					},
				}),
			})

			if (this.currentAnim && this.initPlayerTypeFromPlayingAnimation) {
				this.initPlayerTypeFromPlayingAnimation = false
				this.setPlayerType(R6AnimParts.some((x) => x in data.keyframes) ? "R6" : "R15")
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
			const { track } = this.playingAnim
			if (track) {
				this.scene.avatar.animator.stop(track)
			}
			this.playingAnim = null

			this.trigger("animationStopped")
		}

		this.trigger("currentAnimationChanged", null)
	}

	playAnimation(animId: AnimId) {
		this.stopAnimation()

		this.currentAnim = animId

		if (this.enabled) {
			this.loadAnimation(animId)
		}

		this.trigger("currentAnimationChanged", animId)
	}
}

export class ItemPreviewer extends AvatarPreviewer {
	declare currentOutfit: OutfitChoice
	declare isVisible: boolean
	declare animMap: Record<string, AnyAnimation>
	declare typeSwitch: HTMLElement
	declare dropdown: HTMLElement
	declare dropdownAnims: PreviewAnimation[]
	declare bundleAlts: Record<string, { list: HTMLElement[]; cont?: HTMLElement }>
	declare bundleAnims: HTMLElement
	declare animNameLabel: HTMLElement
	declare buttons: HTMLElement
	declare hatsBtn: HTMLElement
	declare loadToken: number
	declare watchLoad: () => void
	declare parent?: HTMLElement | null
	declare bundleOutfitId?: number | null | undefined
	declare destroyed?: boolean
	declare hasBundleAnims?: boolean
	declare hasDropdown?: boolean
	declare onScreen: boolean
	/** Draws off screen until everything is loaded, so it is complete once shown. */
	declare warmingUp: boolean
	declare showTimer?: ReturnType<typeof setTimeout>
	declare visibility: IntersectionObserver

	constructor() {
		super()

		this.onScreen = false
		this.warmingUp = true
		this.visibility = new IntersectionObserver((entries) => {
			const entry = entries[entries.length - 1]
			this.onScreen = !!entry?.isIntersecting
			this.syncDrawing()
		})

		this.currentOutfit = "current"
		this.isVisible = false
		this.animMap = {}

		const container = html`<div class="btr-preview-container-itempage"></div>`
		container.append(this.container)
		this.container = container
		this.visibility.observe(container)

		const typeSwitch = (this.typeSwitch = html` <div class="btr-playertype-switch" role="group">
			<button type="button" data-type="R6">R6</button>
			<button type="button" data-type="R15">R15</button>
		</div>`)

		this.dropdown = html`<button
			type="button"
			class="btr-anim-dropdown"
			aria-haspopup="menu"
			aria-expanded="false"
			style="display:none"
		>
			<span class="btr-anim-dropdown-label" data-bind="label"></span>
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
		</button>`

		this.dropdownAnims = []
		let animMenu: Menu | null = null

		on(this.dropdown, "click", () => {
			if (animMenu) {
				animMenu.close()
				return
			}

			const shown = this.playingAnim?.id ?? this.currentAnim
			const items = this.dropdownAnims.map((anim) => {
				const item = menuItem({
					label: anim.name,
					role: "menuitemcheckbox",
					onSelect: () => {
						this.playAnimation(anim.assetId)
						animMenu?.close()
					},
				})
				item.setAttribute("aria-checked", String(anim.assetId === shown))
				return item
			})

			animMenu = menu(this.dropdown, items, {
				label: "Animations",
				className: "btr-anim-menu",
				align: "start",
				onClose: () => {
					animMenu = null
				},
			})
		})

		this.bundleAlts = {}
		this.bundleAnims = html` <div class="btr-bundle-animations" style="display:none">
			<div class="btr-bundle-slot">
				<button type="button" class="btr-bundle-btn" data-anim="run" title="Run" aria-disabled="true">
					<div class="btr-anim-icon-run"></div>
				</button>
			</div>
			<div class="btr-bundle-slot">
				<button
					type="button"
					class="btr-bundle-btn"
					data-anim="walk"
					title="Walk"
					aria-disabled="true"
				>
					<div class="btr-anim-icon-walk"></div>
				</button>
			</div>
			<div class="btr-bundle-slot">
				<button
					type="button"
					class="btr-bundle-btn"
					data-anim="fall"
					title="Fall"
					aria-disabled="true"
				>
					<div class="btr-anim-icon-fall"></div>
				</button>
			</div>
			<div class="btr-bundle-slot">
				<button
					type="button"
					class="btr-bundle-btn"
					data-anim="jump"
					title="Jump"
					aria-disabled="true"
				>
					<div class="btr-anim-icon-jump"></div>
				</button>
			</div>
			<div class="btr-bundle-slot">
				<button
					type="button"
					class="btr-bundle-btn"
					data-anim="idle"
					title="Idle"
					aria-disabled="true"
				>
					<div class="btr-anim-icon-idle"></div>
				</button>
			</div>
			<div class="btr-bundle-slot">
				<button
					type="button"
					class="btr-bundle-btn"
					data-anim="swim"
					title="Swim"
					aria-disabled="true"
				>
					<div class="btr-anim-icon-swim"></div>
				</button>
			</div>
			<div class="btr-bundle-slot">
				<button
					type="button"
					class="btr-bundle-btn"
					data-anim="climb"
					title="Climb"
					aria-disabled="true"
				>
					<div class="btr-anim-icon-climb"></div>
				</button>
			</div>
		</div>`

		// Touch has no hover, so a tap opens a button's other versions.
		on(this.bundleAnims, "pointerdown", ".btr-bundle-slot", (ev) => {
			const slot = ev.currentTarget

			if (
				ev.pointerType === "mouse" ||
				slot.classList.contains("open") ||
				!find(slot, ".btr-bundle-alt-container")
			) {
				return
			}

			const open = new AbortController()
			slot.classList.add("open")
			open.signal.addEventListener("abort", () => slot.classList.remove("open"))
			onOutsidePress([slot], () => open.abort(), open.signal)
			on(slot, "click", ".btr-bundle-btn-alt", () => open.abort(), { signal: open.signal })
		})

		this.animNameLabel = html`<div class="btr-animation-name"></div>`

		const buttons = (this.buttons = html` <div class="btr-thumb-btn-container">
			<button
				type="button"
				class="btr-thumb-btn btr-hats-btn"
				title="Accessories"
				aria-label="Accessories"
			>
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path
						d="M7.5 16V6a1.5 1.5 0 0 1 1.5-1.5h6A1.5 1.5 0 0 1 16.5 6v10M7.5 12.5h9M3 16.5c0 1.4 4 2.5 9 2.5s9-1.1 9-2.5"
					></path>
				</svg>
			</button>
			<button type="button" class="btr-thumb-btn btr-body-btn" title="Body" aria-label="Body">
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path
						d="M12 2.75a2.25 2.25 0 1 0 0 4.5a2.25 2.25 0 1 0 0-4.5M4.5 9.75h15M12 9.75v5M12 14.75l-3.5 6.5M12 14.75l3.5 6.5"
					></path>
				</svg>
			</button>
			<button
				type="button"
				class="btr-thumb-btn btr-preview-btn"
				title="3D preview"
				aria-label="3D preview"
			>
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
				>
					<path
						d="M12 2.5l8.5 4.75v9.5L12 21.5l-8.5-4.75v-9.5zM3.5 7.25L12 12l8.5-4.75M12 12v9.5"
					></path>
				</svg>
			</button>
			<div class="btr-thumb-popup btr-body-popup">
				<div class="btr-body-outfits">
					<label class="btr-outfit-header">Outfits</label>

					<button type="button" class="btr-body-outfit-btn selected" data-outfit="current">
						<div class="btr-body-outfit-icon">
							<img alt="" />
						</div>
						<span class="btr-body-outfit-title">Current</span>
					</button>
					<button
						type="button"
						class="btr-body-outfit-btn"
						data-outfit="bundle"
						style="display:none"
					>
						<div class="btr-body-outfit-icon">
							<img alt="" />
						</div>
						<span class="btr-body-outfit-title">Bundle</span>
					</button>
					<button type="button" class="btr-body-outfit-btn" data-outfit="default">
						<div class="btr-body-outfit-icon">
							<img alt="" />
						</div>
						<span class="btr-body-outfit-title">Default</span>
					</button>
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

		void thumbnails.lookup({ type: "Outfit", id: DEFAULT_OUTFIT_ID, size: "150x150" }).then((thumb) => {
			if (thumb?.imageUrl) {
				req(buttons, `.btr-body-outfit-btn[data-outfit="default"] img`).src = thumb.imageUrl
			}
		})

		void loggedInUserPromise.then((userId) => {
			void thumbnails.lookup({ type: "Avatar", id: userId, size: "150x150" }).then((thumb) => {
				const url = thumb?.imageUrl

				if (url) {
					req(buttons, `.btr-body-outfit-btn[data-outfit="current"] img`).src = url
				}
			})
		})

		container.append(this.dropdown, this.typeSwitch, this.bundleAnims, this.animNameLabel, this.buttons)

		const bodyPopup = req(buttons, ".btr-body-popup")
		const inputSliders: { input: HTMLInputElement; update: () => void; scaleName: ScaleName }[] = []

		const loadSliders = (rules: AvatarRules) => {
			for (const input of findAll(bodyPopup, "input")) {
				const scaleName = input.dataset["target"]
				const rule = isScaleName(scaleName) ? rules.scales[scaleName] : undefined

				if (!isScaleName(scaleName) || !rule) {
					continue
				}

				const label = must(input.previousElementSibling, "slider label")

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

					if (!this.appearance) {
						return
					}

					const targetScales = this.appearance.scales
					targetScales[scaleName] = +input.value

					if (scaleName === "width") {
						targetScales.depth = avatarDepth(targetScales.width)
					}

					this.scene.avatar.setScales(targetScales)
					this.selectOutfit("custom")
				})

				input.min = String(rule.min)
				input.max = String(rule.max)
				input.step = String(rule.increment)

				inputSliders.push({ input, update, scaleName })
			}
		}

		const updateSliders = () => {
			if (!this.appearance) {
				return
			}

			for (const slider of inputSliders) {
				slider.input.value = String(this.appearance.scales[slider.scaleName])
				slider.update()
			}
		}

		void getAvatarRules().then((rules) => {
			loadSliders(rules)
			updateSliders()
		})

		this.on("appearanceLoaded", updateSliders)

		const typeUpdate = () => {
			const isR15 = this.playerType === "R15"
			typeSwitch.dataset["type"] = isR15 ? "R15" : "R6"

			for (const button of findAll(typeSwitch, "button")) {
				button.setAttribute(
					"aria-pressed",
					String(button.dataset["type"] === typeSwitch.dataset["type"]),
				)
			}

			for (const input of findAll(bodyPopup, "input")) {
				input.toggleAttribute("disabled", !isR15)
			}
		}

		this.on("playerTypeChanged", typeUpdate)
		typeUpdate()

		on(typeSwitch, "click", "button", (ev) => {
			const type = ev.currentTarget.dataset["type"]

			if ((type === "R6" || type === "R15") && type !== this.playerType) {
				this.setPlayerType(type)
			}
		})

		on(buttons, "click", ".btr-body-outfit-btn", (ev) => {
			const self = ev.currentTarget
			const target = self.dataset["outfit"]
			if (!target || !isOutfitChoice(target) || self.classList.contains("selected")) {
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
					const btn = find(document, "#AssetThumbnail .three-dee-animated-icon")
					if (btn && find(btn, ".icon-pause-fill, .icon-bigstop-fill")) {
						btn.click()
					}
				}
			}, 0)
		}

		ready(disableOrigThumbs)

		const hatsBtn = (this.hatsBtn = req(buttons, ".btr-hats-btn"))
		setPressed(hatsBtn, this.outfitAccessoriesVisible)
		on(hatsBtn, "click", () => {
			this.setOutfitAccessoriesVisible(!this.outfitAccessoriesVisible)
		})

		const previewBtn = req(buttons, ".btr-preview-btn")

		this.on("enabled", () => {
			setPressed(previewBtn, true)
			this.parent?.classList.add("btr-preview-active")
			this.parent?.classList.remove("btr-preview-inactive")

			disableOrigThumbs()
		})

		this.on("disabled", () => {
			setPressed(previewBtn, false)
			this.parent?.classList.remove("btr-preview-active")
			this.parent?.classList.add("btr-preview-inactive")
		})

		on(previewBtn, "click", () => this.setEnabled(!this.enabled))

		const animationChanged = () => {
			const playingAnim = this.getAnimation(this.playingAnim?.id)

			if (playingAnim && isBundleAnimation(playingAnim) && playingAnim.animType === "swim") {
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

				if (anim && isBundleAnimation(anim)) {
					for (const sel of anim.selections) {
						sel.classList.add("selected")
					}
				}

				for (const button of findAll(this.bundleAnims, "button")) {
					button.setAttribute("aria-pressed", String(button.classList.contains("selected")))
				}

				this.animNameLabel.textContent = !anim ? "" : (anim.name ?? null)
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
			this.container.dataset["btrState"] = state

			if (state === "error") {
				this.container.append(errorBox)
				this.show()
			} else {
				errorBox.remove()
			}

			if (state === "ready") {
				this.scene.once("drawn", () => this.show())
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

		// A lost context usually comes back by itself. Only one that stays lost gets the Retry.
		this.scene.on("contextLost", () => {
			setTimeout(() => {
				if (this.scene.contextLost && !this.destroyed) {
					this.loadToken++
					setState("error")
				}
			}, CONTEXT_RESTORE_WAIT)
		})

		this.scene.on("contextRestored", () => {
			if (!this.destroyed && this.container.dataset["btrState"] === "error" && !this.hasFailedLoads()) {
				this.watchLoad()
			}
		})

		// When the outfit changes after a failed fit, the new fit clears that failure.
		this.avatar.on("layeredRequestStateChanged", () => {
			if (
				!this.destroyed &&
				!this.scene.contextLost &&
				this.container.dataset["btrState"] === "error" &&
				!this.hasFailedLoads()
			) {
				this.watchLoad()
			}
		})

		this.on("enabled", () => {
			if (this.container.dataset["btrState"] !== "ready") {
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
		clearTimeout(this.showTimer)
		this.visibility.disconnect()
		this.setEnabled(false)
		this.setVisible(false)
		this.avatar.disposeEffects()
		this.scene.dispose()
	}

	selectOutfit(target: OutfitChoice) {
		if (this.currentOutfit === target) {
			return
		}
		// Custom changed the scales of the loaded appearance.
		const reload = this.currentOutfit === "custom"
		this.currentOutfit = target

		switch (target) {
			case "custom":
				break
			case "current":
				this.setOutfit(null, undefined, reload)
				break
			case "bundle":
				this.setOutfit(this.bundleOutfitId, "Outfit", reload)
				break
			case "default":
				this.setOutfit(DEFAULT_OUTFIT_ID, "Outfit", reload)
				break
			default:
				if (target.startsWith("plr-")) {
					this.setOutfit(+target.slice(4), "Player", reload)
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
		setPressed(this.hatsBtn, this.outfitAccessoriesVisible)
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
		this.syncDrawing()
	}

	override shouldDraw() {
		return this.enabled && this.isVisible && (this.onScreen || this.warmingUp)
	}

	override syncDrawing() {
		super.syncDrawing()

		if (this.warmingUp && this.enabled && this.isVisible && this.onScreen) {
			this.showTimer ??= setTimeout(() => this.show(), SHOW_PATIENCE)
		}
	}

	/** Takes the place of Roblox's thumbnail, for good. */
	show() {
		if (!this.warmingUp) {
			return
		}

		this.warmingUp = false
		clearTimeout(this.showTimer)
		this.container.dataset["btrShown"] = ""
		this.syncDrawing()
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

	setBundleOutfit(outfitId: number | null | undefined) {
		this.bundleOutfitId = outfitId

		const bundleOutfitBtn = req(this.buttons, `.btr-body-outfit-btn[data-outfit="bundle"]`)

		if (outfitId) {
			bundleOutfitBtn.style.display = ""
			req(bundleOutfitBtn, "img").src = ``

			const request = {
				kind: "users/outfits",
				ids: [outfitId],
				size: "150x150",
				isCircular: false,
			} as const
			void orNull(api.thumbnails.of(request, { retries: 0 })).then((found) => {
				const imageUrl = found?.[0]?.imageUrl

				if (imageUrl) {
					req(bundleOutfitBtn, "img").src = imageUrl
				}
			})
		} else {
			bundleOutfitBtn.style.display = "none"
		}
	}

	getAnimation(animId: AnimId | undefined) {
		return animId === undefined ? undefined : this.animMap[animId]
	}

	updateAnimButtons() {
		let numDropdownAnims = this.dropdownAnims.length
		let numBundleAnims = Object.values(this.animMap).filter(
			(x) => x.isBundleAnim && x.assetId !== 0,
		).length

		if (numDropdownAnims + numBundleAnims >= 2) {
			if (!this.hasBundleAnims && numBundleAnims > 0) {
				this.hasBundleAnims = true

				this.bundleAnims.style.display = ""
				this.animNameLabel.textContent =
					Object.values(this.animMap).find((x) => x.assetId === this.currentAnim)?.name || ""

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

	addAnimation(assetId: AnimId, name: string) {
		const anims = Object.values(this.animMap).map((x) => x.name)

		if (anims.includes(name)) {
			for (let i = 2; i < Infinity; i++) {
				const newName = `${name} (${i})`

				if (!anims.includes(newName)) {
					name = newName
					break
				}
			}
		}

		const anim: PreviewAnimation = (this.animMap[assetId] = { assetId, name })

		this.dropdownAnims.push(anim)
		this.updateAnimButtons()

		return anim
	}

	removeBundleAnimations(animType: string) {
		for (const anim of Object.values(this.animMap).filter(isBundleAnimation)) {
			if (anim.animType !== animType) {
				continue
			}

			delete this.animMap[anim.assetId]

			if (anim.isAlt) {
				const cont = anim.btn.parentElement
				anim.btn.remove()

				if (cont && !cont.childElementCount) {
					const type = find(cont.parentElement ?? cont, ".btr-bundle-btn")?.dataset["anim"]
					cont.remove()

					if (type) {
						delete this.bundleAlts[type]?.cont
					}
				}
			} else {
				anim.btn.setAttribute("aria-disabled", "true")
				off(anim.btn, "click", anim.onclick)
			}
		}
	}

	addBundleAnimation(assetId: AnimId, animType: string, assetName?: string) {
		let bundleType = animType
		let isAlt = false
		let altText: string | undefined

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

		if (!isAlt && root.getAttribute("aria-disabled") !== "true") {
			isAlt = true
			altText = "ALT"
		}

		const selections = [root]

		if (isAlt) {
			const alts = (this.bundleAlts[bundleType] = this.bundleAlts[bundleType] || { list: [] })
			let cont = alts.cont

			if (!cont) {
				cont = alts.cont = html`<div class="btr-bundle-alt-container"></div>`
				root.after(cont)
			}

			btn = html`<button type="button" class="btr-bundle-btn-alt">${altText}</button>`
			cont.prepend(btn)

			if (btn.nextElementSibling?.textContent === "NONE") {
				btn.nextElementSibling.after(btn)
			}

			selections.push(cont, btn)
		} else {
			btn.removeAttribute("aria-disabled")
		}

		const anim: BundleAnimation = {
			assetId: assetId,
			name: assetName,
			animType: animType,
			altText: altText,
			isAlt: isAlt,
			isBundleAnim: true,
			selections,
			btn,
			onclick: (ev: Event) => {
				if (anim.assetId) {
					this.playAnimation(anim.assetId)
				} else {
					this.stopAnimation()
				}

				ev.stopImmediatePropagation()
				ev.preventDefault()
			},
		}

		this.animMap[anim.assetId] = anim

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

	const isPreviewableType = (assetTypeId: number | undefined) =>
		assetTypeId !== undefined &&
		(WearableAssetTypeIds.includes(assetTypeId) || AnimationPreviewAssetTypeIds.includes(assetTypeId))

	const frontCameraRotation = [0.15, 0.25, 0] as const
	const backCameraRotation = [0.15, 2.89, 0] as const

	const lastPreviewedAssets: AvatarAsset[] = []
	const invalidAssets: Record<number, boolean> = {}
	let preview: AvatarPreviewer | undefined
	let debounceCounter = 0
	let currentTarget: Element | null | undefined

	const setCameraDir = (preview: AvatarPreviewer, cameraDir: "Front" | "Back") => {
		if (cameraDir === "Back") {
			preview.scene.cameraRotation.set(...backCameraRotation)
		} else {
			preview.scene.cameraRotation.set(...frontCameraRotation)
		}
	}

	const updatePreviewCamera = (preview: AvatarPreviewer) => {
		const addedObjects = new Set<THREE.Object3D>()
		let cameraDir: "Front" | "Back" | undefined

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
					isMesh(object) &&
					object.geometry instanceof THREE.BufferGeometry &&
					object.geometry.getAttribute("position")
				) {
					const position = object.geometry.getAttribute("position")

					for (let i = 0; i < position.count; i++) {
						tempVector.fromBufferAttribute(position, i)

						// Rigid parts are SkinnedMesh with no skinning attributes, which applyBoneTransform reads.
						if (
							isSkinnedMesh(object) &&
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

		setCameraDir(preview, cameraDir || "Front")
	}

	const initPreview = (): AvatarPreviewer => {
		const created = new AvatarPreviewer()
		preview = created

		created.avatar.on("layeredRequestStateChanged", () => {
			if (created.container.parentNode) {
				updatePreviewCamera(created)
			}
		})

		created.container.style.pointerEvents = "none"

		// Nothing on the page offers a Retry here, so a context that stays lost is replaced.
		created.scene.on("contextLost", () => {
			setTimeout(() => {
				if (created.scene.contextLost) {
					created.scene.rebuildRenderer()
				}
			}, CONTEXT_RESTORE_WAIT)
		})

		created.scene.cameraControlsEnabled = false
		created.scene.cameraSlideEnabled = false
		created.scene.cameraSlide = 0
		created.scene.cameraRotation.set(...frontCameraRotation)

		const rotBtn = html`<span class="btr-hover-preview-camera-rotate"></span>`
		created.container.append(rotBtn)

		on(rotBtn, "mousedown", (ev) => {
			if (ev.button !== 0) {
				return
			}
			let reqId: number | undefined
			let last: number | undefined

			const update = (time: number) => {
				const elapsed = time - (last || time)
				last = time

				created.scene.cameraRotation.y += elapsed / 1e3
				reqId = requestAnimationFrame(update)
			}

			reqId = requestAnimationFrame(update)

			const mouseup = (ev: MouseEvent) => {
				if (ev.button !== 0) {
					return
				}
				ev.preventDefault()
				ev.stopImmediatePropagation()

				off(document.documentElement, "mouseup", mouseup)
				on(
					document.documentElement,
					"click",
					(ev) => {
						// Swallows the click the release makes.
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

		return created
	}

	const clearTarget = () => {
		currentTarget = null
		debounceCounter++

		if (preview) {
			preview.setEnabled(false)

			preview.container.parentElement?.classList.remove("btr-preview-container-parent")
			preview.container.remove()

			while (lastPreviewedAssets.length) {
				lastPreviewedAssets.pop()?.remove()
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

			const warming = initPreview()
			warming.setEnabled(true)

			await warming.waitForAppearance()

			// A hover that started meanwhile owns the preview now.
			if (!currentTarget) {
				warming.setEnabled(false)
			}
		}

		requestIdleCallback(() => void warmUp(), { timeout: 3000 })
	}

	/** First, which wearable or animation each lookup found. Then the bundle's own outfit, if any. */
	const readBundle = async (bundleId: BundleId): Promise<[ItemRef[], AvatarOutfit | null]> => {
		const list = (await bundleDetails.get(bundleId))?.items

		if (!list) {
			throw new Error("bundle details have no items")
		}
		const refPromises: Promise<ItemRef | null>[] = []
		const outfitPromises: Promise<AvatarAppearance | null>[] = []

		// A part that fails is left out, so the rest of the bundle still previews.
		for (const { type, id } of list) {
			if (type === "Asset") {
				refPromises.push(
					AssetCache.resolveAsset(id).then(
						(assetRequest) => ({
							AssetId: id,
							AssetTypeId: assetRequest.assetTypeId,
						}),
						() => null,
					),
				)
			} else if (type === "UserOutfit") {
				outfitPromises.push(orNull(api.avatar.outfit({ outfitId: id })))
			}
		}

		const [refs, outfits] = await Promise.all([Promise.all(refPromises), Promise.all(outfitPromises)])

		return [refs.filter((ref) => ref !== null), outfits.find(isAvatarOutfit) ?? null]
	}

	/** The idle animation of an avatar animation's model: the heaviest one of its idle group. */
	const idleAnimationOf = (model: RBXInstance[]): AnimId | null => {
		const folder = model.find((x) => x["Name"] === "R15Anim" && x["ClassName"] === "Folder")
		const group =
			folder &&
			(folder.Children.find((x) => String(x["Name"]).toLowerCase().includes("idle")) ||
				folder.Children[0])
		const anim =
			group &&
			group.Children.map((x) => ({
				id: animationIdOf(x),
				weight: Number(x.Children[0]?.["Value"]) || 0,
			}))
				.filter((x) => x.id)
				.reduce((prev, cur) => (!prev || cur.weight > prev.weight ? cur : prev))

		return anim ? anim.id : null
	}

	const animationIdOf = (inst: RBXInstance | undefined): string | null => {
		const url: unknown = inst?.["AnimationId"]
		return typeof url === "string" ? AssetCache.getAssetIdFromUrl(url) : null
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

				const anchor = find<HTMLAnchorElement>(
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
				if (img && invalidThumbnails.includes(img.src)) {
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
				let targetOutfitId: number | undefined
				let playingAnimId: AnimId | undefined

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

					// Adding an asset or animation made it, just before.
					const shown = preview ?? initPreview()

					shown.setOutfit(targetOutfitId, "Outfit")
					shown.initPlayerTypeFromPlayingAnimation = true

					if (shown.appearance) {
						shown.setPlayerType(shown.appearance.playerAvatarType)
					}

					if (playingAnimId) {
						shown.playAnimation(playingAnimId)
					} else {
						shown.loadDefaultAnimation()
					}

					void shown.waitForAppearance().then(() => {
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

						updatePreviewCamera(shown)

						thumbCont.append(shown.container)
						thumbCont.classList.add("btr-preview-container-parent")
					})
				}

				const showPreview = (shown: AvatarPreviewer) => {
					if (isLibraryItem) {
						thumbCont.classList.add("btr-preview-loading")
					}

					shown.setEnabled(true)
				}

				const addAnimationPreview = (animId: AnimId) => {
					const shown = preview ?? initPreview()
					playingAnimId = animId
					showPreview(shown)
				}

				const addAssetPreview = (assetId: number, assetTypeId: number, meta?: AssetMeta) => {
					if (assetTypeId === AssetType.Animation) {
						addAnimationPreview(assetId)
						return
					}

					const shown = preview ?? initPreview()
					const asset = shown.addAssetPreview(assetId, assetTypeId, meta)
					if (!asset) {
						return
					}

					lastPreviewedAssets.push(asset)
					showPreview(shown)
				}

				const addItems = async (items: ItemRef[], outfit: AvatarOutfit | null) => {
					if (debounceCounter !== debounce) {
						return
					}

					if (outfit) {
						targetOutfitId = outfit.id
					}

					let curAnim: (ItemRef & { AssetTypeId: number }) | undefined
					for (const item of items) {
						const type = item.AssetTypeId

						if (type === undefined) {
							continue
						}

						if (WearableAssetTypeIds.includes(type)) {
							addAssetPreview(
								item.AssetId,
								type,
								outfit?.assets.find((x) => x.id === item.AssetId)?.meta,
							)
						} else if (AnimationPreviewAssetTypeIds.includes(type)) {
							if (
								!curAnim ||
								type === AssetType.EmoteAnimation ||
								(type === AssetType.IdleAnimation &&
									curAnim.AssetTypeId !== AssetType.EmoteAnimation)
							) {
								curAnim = { AssetId: item.AssetId, AssetTypeId: type }
							}
						}
					}

					if (curAnim) {
						if (curAnim.AssetTypeId === AssetType.Animation) {
							addAnimationPreview(curAnim.AssetId)
						} else if (curAnim.AssetTypeId === AssetType.EmoteAnimation) {
							const model = await AssetCache.loadModel(curAnim.AssetId)
							if (debounceCounter !== debounce || !model) {
								return
							}

							const animId = animationIdOf(model.find((x) => x["ClassName"] === "Animation"))

							if (animId) {
								addAnimationPreview(animId)
							}
						} else {
							const model = await AssetCache.loadModel(curAnim.AssetId)
							if (debounceCounter !== debounce || !model) {
								return
							}

							const animId = idleAnimationOf(model)

							if (animId) {
								addAnimationPreview(animId)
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

					let bundle: [ItemRef[], AvatarOutfit | null]

					try {
						bundle = await readBundle(toBundleId(assetId))
					} catch {
						return giveUp()
					}

					void addItems(...bundle)
				} else {
					const info = await AssetCache.resolveAsset(assetId).then(
						(assetRequest): ItemRef => ({
							AssetId: assetId,
							AssetTypeId: assetRequest.assetTypeId,
						}),
						() => null,
					)

					if (debounceCounter !== debounce) {
						return
					}

					if (!info) {
						return giveUp()
					}

					// Avatar backgrounds and the like have nothing to put on the avatar.
					if (!isPreviewableType(info.AssetTypeId)) {
						invalidAssets[assetId] = true
						return giveUp()
					}

					if (!isLibraryItem) {
						thumbCont.classList.add("btr-preview-loading")
					}

					void addItems([info], null)
				}
			})
		},
	}
})()
