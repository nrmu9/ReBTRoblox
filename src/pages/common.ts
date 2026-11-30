import { deferredPromise } from "@/core/deferred"
import { IS_DEV_MODE } from "@/core/env"
import { html } from "@/core/html"
import { backgroundScript, injectScript } from "@/core/messaging"
import { isId, isKey, isOneOf, isRecord, isText } from "@/core/pageInput"
import { FRIEND_ACTIONS } from "@/core/messages"
import { currentPage } from "@/core/page"
import { observe } from "@/core/watch"
import { assert, bufferToString, delay, formatFileName, formatNumber, ready } from "@/core/util"
import { loadOptionalFeature, type Feature } from "@/feat/loadFeature"
import { isNewShell } from "@/core/hydration"
import { Navigation } from "@/feat/navigation"
import { RobuxToCash } from "@/feat/robuxToCash"
import { initRobuxAfterPurchase } from "@/feat/robux/afterPurchase"
import { initBuyWithoutReload } from "@/feat/robux/buyWithoutReload"
import { initSendRobuxSheet } from "@/feat/robux/sendRobux"
import { recordPresences } from "@/feat/activity/presence"
import { presence as presenceCache } from "@/api/cache"
import { listOf } from "@/api/check"
import { readPresence } from "@/api/endpoints/presence"
import { onRobloxResponse } from "@/feat/robloxResponses"
import { recordExperimentPage } from "@/feat/experimentHints"
import { SETTINGS } from "@/feat/settings"
import { SettingsModal, watchSettingsMenu } from "@/feat/settingsModal"
import { watchActivityWarning } from "@/feat/activity/warning"
import { watchUnfriendAlerts } from "@/feat/unfriendToast"
import { watchWhatsNew } from "@/feat/whatsNew"
import { startChatSearch } from "@/feat/chatSearch"
import { initWhatAmIJoining } from "@/feat/servers/whatAmIJoining"
import { AssetCache } from "@/rbx/AssetCache"
import { AssetType } from "@/rbx/Constants"
import { RobloxApi } from "@/rbx/RobloxApi"
import { pageInit, pageReset } from "@/core/page"
import { btrFastSearch } from "@/feat/fastSearch"
import { btrVoiceStatus } from "@/feat/voiceStatus"
import { initPrivacyToggles } from "@/feat/privacy/toggles"
import { watchGameErrorPage } from "@/feat/privateGames/detect"
import { initQuickPlay } from "@/feat/quickPlay/tiles"
import { watchHiddenPages } from "@/feat/hiddenPages/detect"
import { query } from "@/core/query"
import { onceFn } from "@/core/util"
import { initPinnedFriends } from "@/feat/profile/pinnedFriends"
import type { ItemPreviewer } from "@/rbx/Preview"

export const pageLoad: Record<string, any> = {}

/** @deprecated use defineFeature (src/core/features) */
export const onPageLoad = (fn: (...args: any[]) => void) => {
	const pageName = currentPage?.name
	assert(pageName)

	pageLoad[pageName] ??= []
	pageLoad[pageName].push(fn)
}

/** @deprecated use defineFeature (src/core/features) */
export const onPageReset = (fn: (...args: any[]) => void) => {
	const pageName = currentPage?.name
	assert(pageName)

	pageReset[pageName] ??= []
	pageReset[pageName].push(fn)
}

export let loggedInUserPromise = deferredPromise<number>()
export let loggedInUser = -1

export const setLoggedInUser = (userId: number): void => {
	loggedInUser = userId
}

const InvalidExplorableAssetTypeIds = [1, 3, 4, 5, 6, 7, 16, 21, 22, 32, 33, 34, 35, 37, 63]
const InvalidDownloadableAssetTypeIds = [21, 32, 34]

const ContainerAssetTypeIds = {
	[AssetType.EmoteAnimation]: (x: any) => x.findFirstChildOfClass("Animation")?.getProperty("AnimationId"),
	[AssetType.MeshPart]: (x: any) => x.findFirstChildOfClass("MeshPart")?.getProperty("MeshID", true),
	[AssetType.TShirt]: (x: any) => x.findFirstChildOfClass("ShirtGraphic")?.getProperty("Graphic"),
	[AssetType.Shirt]: (x: any) => x.findFirstChildOfClass("Shirt")?.getProperty("ShirtTemplate"),
	[AssetType.Pants]: (x: any) => x.findFirstChildOfClass("Pants")?.getProperty("PantsTemplate"),
	[AssetType.Decal]: (x: any) => x.findFirstChildOfClass("Decal")?.getProperty("Texture"),
	[AssetType.Face]: (x: any) => x.findFirstChildOfClass("Decal")?.getProperty("Texture"),
}

export const WearableAssetTypeIds = [
	2, 8, 11, 12, 17, 18, 27, 28, 29, 30, 31, 41, 42, 43, 44, 45, 46, 47, 57, 58, 64, 65, 66, 67, 68, 69, 70,
	71, 72, 76, 77, 79,
]
export const AnimationPreviewAssetTypeIds = [24, 48, 49, 50, 51, 52, 53, 54, 55, 56, 61]
export const AccessoryAssetTypeIds = [
	8, 41, 42, 43, 44, 45, 46, 47, 57, 58, 64, 65, 66, 67, 68, 69, 70, 71, 72,
]

export { formatNumber }

/** Null leaves it as is. The observer runs before paint, so Roblox's own text is never seen. */
export const keepText = (
	elem: HTMLElement,
	getText: () => string | null,
	attributeFilter?: string[],
	signal?: AbortSignal,
) => {
	const apply = () => {
		const text = getText()

		// A count is a leaf. Never write over something that holds markup.
		if (text !== null && elem.childElementCount === 0 && elem.textContent !== text) {
			elem.textContent = text
		}
	}

	const options = {
		...(attributeFilter ? { attributes: true, attributeFilter } : {}),
		characterData: true,
		childList: true,
		subtree: true,
	}

	observe(elem, options, apply, { signal })
	apply()
}

export const formatUrlName = (name: string, def = "Name") =>
	encodeURIComponent(
		name
			.replace(/[']/g, "")
			.replace(/\W+/g, "-")
			.replace(/^-+|-+$/g, "") || def,
	)

export function onMouseEnter(
	element: HTMLElement,
	selector: string | ((el: HTMLElement) => void),
	callback: (...args: any[]) => void,
) {
	if (typeof selector === "function") {
		element.$on("mouseenter", () => selector(element))
		return
	}

	let hovering = false

	element.$on("mouseover", selector, (event: Event) => {
		if (!hovering) {
			hovering = true

			const currentTarget = event.currentTarget as HTMLElement
			currentTarget.$on(
				"mouseleave",
				() => {
					hovering = false
				},
				{ once: true },
			)

			callback(currentTarget)
		}
	})
}

export function startDownload(blobUrl: string, fileName: string) {
	const link = document.createElement("a")
	link.setAttribute("download", fileName || "file")
	link.setAttribute("href", blobUrl)
	document.body.append(link)
	link.click()
	link.remove()
}

export function getAssetFileType(assetTypeId: number, input: ArrayBuffer | Uint8Array) {
	const buffer = input instanceof ArrayBuffer ? new Uint8Array(input) : input

	switch (assetTypeId) {
		case 1:
			if (buffer) {
				switch (buffer[0]) {
					case 0xff:
						return "jpg"
					case 0x89:
					default:
						return "png"
					case 0x4d:
						return "tif"
					case 0x49:
						return "tif"
					case 0x47:
						return "gif"
					case 0x42:
						return "bmp"
				}
			}

			return "png"
		case 3:
			if (buffer) {
				const header = bufferToString(buffer.subarray(0, 4))
				switch (header) {
					case "RIFF":
						return "wav"
					case "OggS":
						return "ogg"
					default:
						return "mp3"
				}
			}

			return "mp3"
		case 4:
			return "mesh"
		case 63:
			return "xml"
		case 9:
			return (buffer && buffer[7] !== 0x21 && "rbxlx") || "rbxl"
		default:
			return (buffer && buffer[7] !== 0x21 && "rbxmx") || "rbxm"
	}
}

/** setMaxPage and the total only exist on the selectable variant; no caller mixes the two. */
export interface Pager extends HTMLElement {
	curPage: number
	maxPage: number
	setPage(page: number): void
	setMaxPage(maxPage: number): void
	togglePrev(enabled: boolean): void
	toggleNext(enabled: boolean): void
	onsetpage?: (page: number) => void
	onprevpage?: () => void
	onnextpage?: () => void
}

export function createPager(noSelect?: boolean, hideWhenEmpty?: boolean): Pager {
	const pager = html` <div class="btr-pager-holder">
		<ul class="btr-pager">
			<li class="btr-pager-prev">
				<button class="btn-generic-left-sm">
					<span class="icon-left"></span>
				</button>
			</li>
			<li class="btr-pager-mid"><span>Page </span><span class="btr-pager-cur"></span></li>
			<li class="btr-pager-next">
				<button class="btn-generic-right-sm">
					<span class="icon-right"></span>
				</button>
			</li>
		</ul>
	</div>` as Pager

	if (!noSelect) {
		pager.$req(".btr-pager-mid").replaceWith(
			html` <li class="btr-pager-mid">
				<span>Page</span><input class="btr-pager-cur" type="text" value="1" /><span
					>of <span class="btr-pager-total"></span
				></span>
			</li>`,
		)
	}

	const prev = pager.$req(".btr-pager-prev")
	const next = pager.$req(".btr-pager-next")
	const cur = pager.$req<HTMLInputElement>(".btr-pager-cur")

	pager.curPage = 1
	pager.maxPage = 1

	pager.togglePrev = (enabled) => {
		prev.$req<HTMLButtonElement>("button").disabled = !enabled
	}
	pager.toggleNext = (enabled) => {
		next.$req<HTMLButtonElement>("button").disabled = !enabled
	}

	pager.setPage = (page) => {
		pager.curPage = page

		if (noSelect) {
			cur.textContent = String(page)
			pager.togglePrev(page > 1)
		} else {
			cur.value = String(page)
			pager.togglePrev(page > 1)
			pager.toggleNext(page < pager.maxPage)
		}
	}

	pager.setPage(1)

	prev.$req("button").$on("click", (ev) => {
		pager.onprevpage?.()
		ev.preventDefault()
	})

	next.$req("button").$on("click", (ev) => {
		pager.onnextpage?.()
		ev.preventDefault()
	})

	if (!noSelect) {
		const tot = pager.$req(".btr-pager-total")

		pager.onprevpage = () => {
			if (pager.curPage > 1) {
				pager.onsetpage?.(pager.curPage - 1)
			}
		}
		pager.onnextpage = () => {
			if (pager.curPage < pager.maxPage) {
				pager.onsetpage?.(pager.curPage + 1)
			}
		}

		pager.setMaxPage = (maxPage) => {
			pager.maxPage = maxPage
			tot.textContent = String(maxPage)

			if (hideWhenEmpty) {
				pager.style.display = maxPage < 2 ? "none" : ""
			}

			pager.toggleNext(pager.curPage < maxPage)
		}

		pager.setMaxPage(1)

		{
			const updateInputWidth = () => {
				cur.style.width = "0px"
				cur.style.width = `${Math.max(32, Math.min(100, cur.scrollWidth + 12))}px`
			}

			cur.addEventListener("input", updateInputWidth)
			cur.addEventListener("change", updateInputWidth)

			// Reflects width changes made through the value property, which neither event covers.
			const descriptor: PropertyDescriptor = {
				configurable: true,

				get() {
					delete this.value
					const result = this.value
					Object.defineProperty(cur, "value", descriptor)
					return result
				},
				set(x) {
					delete this.value
					this.value = x
					Object.defineProperty(cur, "value", descriptor)
					updateInputWidth()
				},
			}

			Object.defineProperty(cur, "value", descriptor)
		}

		cur.$on<KeyboardEvent>("keydown", (e) => e.keyCode === 13 && cur.blur())
		cur.$on("blur", () => {
			let page = parseInt(cur.value, 10)

			if (!Number.isNaN(page) && pager.onsetpage) {
				page = Math.max(1, Math.min(pager.maxPage, page))

				if (pager.curPage !== page) {
					pager.onsetpage(page)
				} else {
					pager.setPage(page)
				}
			} else {
				cur.value = String(pager.curPage)
			}
		})
	}

	return pager
}

let redirectIndexCounter = 0
export const redirectEvents = (from: HTMLElement, to: HTMLElement, bubbles = false) => {
	const redirectIndex = redirectIndexCounter
	redirectIndexCounter += 2

	from.dataset.redirectEvents = String(redirectIndex)
	to.dataset.redirectEvents = String(redirectIndex + 1)

	injectScript.call(
		"redirectEvents",
		`[data-redirect-events="${redirectIndex}"]`,
		`[data-redirect-events="${redirectIndex + 1}"]`,
		bubbles,
	)
}

const initReactFriends = () => {
	injectScript.call("initReactFriends")
}

const initReactRobuxToCash = () => {
	if (!RobuxToCash.isEnabled()) {
		return
	}

	injectScript.call("initReactRobuxToCash")
}

const angularTemplateCache: Record<string, any> = {}

/** Serialized as XML, which Angular reads as HTML; getHTML() isn't in every supported Chrome. */
const markupOf = (body: HTMLElement) => {
	const serializer = new XMLSerializer()
	return [...body.childNodes].map((node) => serializer.serializeToString(node)).join("")
}

export const modifyAngularTemplate = (
	keyArray: string | string[],
	callback: (...templates: HTMLElement[]) => void,
) => {
	if (typeof keyArray === "string") {
		keyArray = [keyArray]
	}

	const listener = {
		finished: false,

		update() {
			for (const key of keyArray) {
				// Chrome can answer the first key before the rest have an entry at all.
				if (!angularTemplateCache[key]?.body) {
					return
				}
			}

			if (this.finished) {
				return
			}
			this.finished = true

			const args: any[] = []

			for (const key of keyArray) {
				const cacheEntry = angularTemplateCache[key]
				cacheEntry.listeners.delete(listener)
				args.push(cacheEntry.body)
			}

			try {
				callback(...args)
			} catch (ex) {
				console.error(ex)
			}

			for (const key of keyArray) {
				const cacheEntry = angularTemplateCache[key]
				injectScript.send("updateTemplate", key, markupOf(cacheEntry.body))
			}
		},
	}

	for (const key of keyArray) {
		const cacheEntry = (angularTemplateCache[key] = angularTemplateCache[key] || {
			listeners: new Set(),
			listening: false,
		})
		cacheEntry.listeners.add(listener)

		if (!cacheEntry.listening) {
			cacheEntry.listening = true
			injectScript.send("listenForTemplate", key)
		}
	}

	if (IS_DEV_MODE) {
		ready(() =>
			setTimeout(() => {
				if (!listener.finished) {
					console.warn(`Missing templates in modifyTemplate ${JSON.stringify(keyArray)}`)
				}
			}, 5e3),
		)
	}
}

const initAngularTemplates = () => {
	injectScript.listen("initTemplate", (key, markup) => {
		// Only templates asked for, and of a size a template could be.
		if (!isKey(key) || !angularTemplateCache[key] || !isText(markup, 2_000_000)) {
			return
		}

		// self closing tag support
		const html = markup.replace(/<([\w-:]+)([^>]*)\/>/gi, "<$1$2></$1>")

		const cacheEntry = angularTemplateCache[key]
		cacheEntry.body = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body

		for (const listener of cacheEntry.listeners.values()) {
			listener.update()
		}
	})
}

/** Roblox refuses every asset to anyone signed out, so for them it never loads. */
export const loadPreviewer = async (): Promise<Feature<"previewer">> => {
	if ((await loggedInUserPromise) <= 0) {
		return new Promise(() => {})
	}

	return loadOptionalFeature("previewer")
}

const BUNDLE_RETRY_WAIT = 1500

export const initPreview = async (assetId: number, assetTypeId: number | null, isBundle: boolean) => {
	if (!SETTINGS.get("itemdetails.itemPreviewer") || (await loggedInUserPromise) <= 0) {
		return
	}

	const isPreviewable =
		assetTypeId !== null &&
		(AnimationPreviewAssetTypeIds.includes(assetTypeId) || WearableAssetTypeIds.includes(assetTypeId))
	if (!isBundle && !isPreviewable) {
		return
	}

	const previewerMode = SETTINGS.get("itemdetails.itemPreviewerMode")
	let autoLoading = false

	const assetPromises: any[] = []
	let currentOutfitId: any
	let playedAnimation: any
	let bundleType: string | undefined
	let preview: any

	let previewPromise = deferredPromise<ItemPreviewer | null>()

	const setOutfit = (outfitId: any) => {
		if (!preview) {
			currentOutfitId = outfitId
			return
		}

		preview.setBundleOutfit(outfitId)

		if (bundleType !== "AvatarAnimations") {
			preview.selectOutfit("bundle")
		}
	}

	const loadPreview = onceFn(async () => {
		const { ItemPreviewer } = await loadOptionalFeature("previewer")
		preview = new ItemPreviewer()

		if (currentOutfitId) {
			setOutfit(currentOutfitId)
		}

		const disabledTypes = [
			AssetType.ClimbAnimation,
			AssetType.FallAnimation,
			AssetType.IdleAnimation,
			AssetType.JumpAnimation,
			AssetType.RunAnimation,
			AssetType.SwimAnimation,
			AssetType.WalkAnimation,
			AssetType.Animation,
			AssetType.EmoteAnimation,
		]

		if (
			(assetTypeId === null || !disabledTypes.includes(assetTypeId)) &&
			bundleType !== "AvatarAnimations"
		) {
			const defaultAnimsR15 = {
				run: [913376220],
				walk: [913402848],
				swim: [913384386],
				swimidle: [913389285],
				jump: [507765000],
				idle: [507766388, 507766666],
				fall: [507767968],
				climb: [507765644],
			}

			const defaultAnimsR6 = {
				run: [180426354],
				walk: [],
				swim: [],
				swimidle: [],
				jump: [125750702],
				idle: [180435571, 180435792],
				fall: [180436148],
				climb: [180436334],
			}

			const applyAnimation = () => {
				const anims = preview.playerType === "R6" ? defaultAnimsR6 : defaultAnimsR15

				for (const [category, assetIds] of Object.entries(anims) as [string, any][]) {
					preview.removeBundleAnimations(category)

					for (const assetId of assetIds) {
						preview.addBundleAnimation(assetId, category, "")
					}
				}

				preview.playAnimation(anims.idle[0])
				preview.canStopAnimationIfAutoSkin = true
			}

			preview.on("playerTypeChanged", applyAnimation)
			applyAnimation()
		}

		previewPromise.$resolve(preview)
	})

	const addAsset = async (assetId: number, assetTypeId: number | null, assetName: string, meta: any) => {
		if (assetTypeId !== null && AnimationPreviewAssetTypeIds.includes(assetTypeId)) {
			await loadPreview()
			preview.setVisible(true)
			preview.previewsAnimations = true

			if (!autoLoading && (previewerMode === "always" || previewerMode === "animations")) {
				autoLoading = true
				ready(() => preview.setEnabled(true))
			}

			if (assetTypeId === 24) {
				// Animation asset, no need to process
				preview.addAnimation(assetId, assetName)

				if (!playedAnimation) {
					playedAnimation = true
					preview.initPlayerTypeFromPlayingAnimation = true
					preview.playAnimation(assetId)
				}
			} else if (assetTypeId === 61) {
				// Emote asset, contains an Animation
				const model = await AssetCache.loadModel(assetId)
				const animation = model.find((x: any) => x.ClassName === "Animation")
				const animationId = AssetCache.getAssetIdFromUrl(animation.AnimationId)

				preview.addAnimation(animationId, assetName)

				if (!playedAnimation) {
					playedAnimation = true
					preview.initPlayerTypeFromPlayingAnimation = true
					preview.playAnimation(animationId)
				}
			} else {
				// Avatar animation
				const model = await AssetCache.loadModel(assetId)
				const folder = model.find((x: any) => x.Name === "R15Anim")

				for (const value of folder.Children) {
					if (value.ClassName !== "StringValue") {
						continue
					}

					preview.removeBundleAnimations(value.Name)

					for (const animation of value.Children) {
						if (animation.ClassName !== "Animation") {
							continue
						}

						const animationId = AssetCache.getAssetIdFromUrl(animation.AnimationId)

						preview.addBundleAnimation(animationId, value.Name, assetName)

						if (!playedAnimation && (!isBundle || value.Name === "idle")) {
							playedAnimation = true
							preview.initPlayerTypeFromPlayingAnimation = true
							preview.playAnimation(animationId)
						}
					}
				}
			}
		} else if (assetTypeId !== null && WearableAssetTypeIds.includes(assetTypeId)) {
			await loadPreview()

			const asset = preview.addAssetPreview(assetId, assetTypeId, meta)
			if (!asset) {
				return
			}

			preview.setVisible(true)

			if (!autoLoading && previewerMode === "always") {
				autoLoading = true
				ready(() => preview.setEnabled(true))
			}
		}
	}

	if (document.visibilityState === "hidden") {
		await new Promise<void>((resolve) =>
			document.$on("visibilitychange", () => resolve(), { once: true }),
		)
	}

	if (isBundle) {
		assetPromises.push(
			RobloxApi.catalog.getBundleDetails(assetId).then(async (details: any) => {
				bundleType = details.bundleType

				const outfitPromise = new Promise((resolve) => {
					const promises: any[] = []

					for (const item of details.items) {
						if (item.type === "UserOutfit") {
							promises.push(
								RobloxApi.avatar
									.getOutfitDetails(item.id)
									.catch(() =>
										delay(BUNDLE_RETRY_WAIT).then(() =>
											RobloxApi.avatar.getOutfitDetails(item.id),
										),
									)
									.then((details) => {
										if (details?.outfitType === "Avatar") {
											resolve(details)
										}
									}),
							)
						}
					}

					// Settled, not all: one failed lookup left every bundle item waiting forever.
					Promise.allSettled(promises).then(() => resolve(null))
				})

				const bundlePromises: any[] = []

				bundlePromises.push(
					outfitPromise.then((outfit: any) => {
						if (outfit) {
							setOutfit(outfit.id)
						}
					}),
				)

				for (const item of details.items) {
					if (item.type === "Asset") {
						bundlePromises.push(
							AssetCache.resolveAsset(item.id)
								.catch(() =>
									delay(BUNDLE_RETRY_WAIT).then(() => AssetCache.resolveAsset(item.id)),
								)
								.then(async (assetRequest: any) => {
									const outfit = await outfitPromise
									return addAsset(
										item.id,
										assetRequest.assetTypeId,
										item.name,
										(outfit as any)?.assets.find((x: any) => x.id === item.id)?.meta,
									)
								}),
						)
					}
				}

				return Promise.all(bundlePromises)
			}),
		)
	} else {
		assetPromises.push(
			addAsset(
				assetId,
				assetTypeId,
				query<HTMLElement>("#item-container")?.dataset.itemName || "Asset",
				undefined,
			),
		)
	}

	Promise.all(assetPromises)
		.then(async () => {
			if (!preview) {
				return null
			}

			await preview.waitForAppearance()

			let gotAnything = false

			for (const asset of preview.previewAssets.values()) {
				if (!asset.isEmpty()) {
					gotAnything = true
					break
				}
			}

			// A failed load shows its Retry; only an item with nothing to show is hidden.
			if (!gotAnything && !currentOutfitId && !playedAnimation && !preview.hasFailedLoads()) {
				preview.setEnabled(false)
				preview.setVisible(false)
			}
		})
		.finally(() => {
			if (!preview) {
				previewPromise.$resolve(null)
			}
		})

	return previewPromise
}

const canDownloadAssetCache: Record<string, any> = {}
const canDownloadAsset = (assetId: number, assetTypeId: number) =>
	(canDownloadAssetCache[assetId] =
		canDownloadAssetCache[assetId] ||
		(async () => {
			// Roblox refuses every asset to anyone signed out, so these buttons would only fail.
			if ((await loggedInUserPromise) <= 0) {
				return false
			}

			// Assumes the item's page is open; pages for models you can't access are hidden.

			if (
				/*assetTypeId === AssetType.Model ||*/ assetTypeId === AssetType.Plugin ||
				assetTypeId === AssetType.Audio
			) {
				const json = await RobloxApi.assetdelivery.requestAssetV2(String(assetId), {
					browserAssetRequest: true,
				})

				if (!json?.locations) {
					return false
				}
			}

			return true
		})())

export const initExplorer = async (assetId: any, assetTypeId: any, isBundle?: any) => {
	if (
		!SETTINGS.get("itemdetails.explorerButton") ||
		(!isBundle && InvalidExplorableAssetTypeIds.includes(assetTypeId))
	) {
		return
	}

	if (!isBundle) {
		const canDownload = await canDownloadAsset(assetId, assetTypeId)
		if (!canDownload) {
			return
		}
	}

	const btnCont = html` <div class="btr-explorer-button-container btr-temp-fixed">
		<a class="btr-explorer-button">
			<span class="btr-icon-explorer"></span>
		</a>
		<div class="btr-explorer-popover">
			<div class="btr-explorer-parent"></div>
		</div>
	</div>`

	loadOptionalFeature("explorer").then((mod: any) => {
		const explorer = new mod.Explorer()
		let explorerInitialized = false

		const popover = btnCont.$req(".btr-explorer-popover")
		popover.$req(".btr-explorer-parent").replaceWith(explorer.element)

		btnCont.$on("click", ".btr-explorer-button", () => {
			if (popover.classList.contains("visible")) {
				popover.classList.remove("visible")
				explorer.setActive(false)
				return
			}

			popover.classList.add("visible")
			popover.style.left = `calc(50% - ${popover.clientWidth / 2}px)`

			if (!explorerInitialized) {
				explorerInitialized = true

				const updateLoadingText = (perc: number) =>
					explorer.setLoadingText(`Loading... ${Math.floor(perc * 100 + 0.5)}%`)
				explorer.setLoadingText(`Downloading...`)

				if (isBundle) {
					let first = true
					RobloxApi.catalog.getBundleDetails(assetId).then(async (details: any) => {
						for (const item of details.items) {
							if (item.type === "Asset") {
								AssetCache.loadModel(
									item.id,
									{ async: true, onProgress: first && updateLoadingText },
									(model: any) => explorer.addModel(item.name, model),
								)
								first = false
							}
						}
					})
				} else if (assetTypeId === AssetType.Head || assetTypeId === AssetType.DynamicHead) {
					AssetCache.loadModel(
						assetId,
						{ async: true, onProgress: updateLoadingText, format: "avatar_meshpart_head" },
						(model: any) => {
							AssetCache.loadModel(assetId, { async: true }, (model: any) =>
								explorer.addModel("SpecialMesh", model),
							)
							explorer.addModel("MeshPart", model)
						},
					)
				} else if (AccessoryAssetTypeIds.includes(assetTypeId)) {
					AssetCache.loadModel(
						assetId,
						{ async: true, onProgress: updateLoadingText, format: "avatar_meshpart_accessory" },
						(model: any) => {
							if (assetTypeId <= AssetType.WaistAccessory) {
								// is not layered clothing
								AssetCache.loadModel(assetId, { async: true }, (model: any) =>
									explorer.addModel("SpecialMesh", model),
								)
							}
							explorer.addModel("MeshPart", model)
						},
					)
				} else {
					AssetCache.loadModel(
						assetId,
						{ async: true, onProgress: updateLoadingText },
						(model: any) =>
							explorer.addModel("Default", model, { open: assetTypeId !== AssetType.Place }),
					)
				}
			}

			explorer.select([])
			explorer.setActive(true)

			const popLeft =
				explorer.element.getBoundingClientRect().right + 276 >= document.documentElement.clientWidth
			explorer.element.$find(".btr-properties").classList.toggle("left", popLeft)
		})

		document.body.$on("mousedown", (ev) => {
			if (
				popover.classList.contains("visible") &&
				!btnCont.contains(ev.target as Node) &&
				!explorer.getRootElement().contains(ev.target)
			) {
				popover.classList.remove("visible")
				explorer.setActive(false)
			}
		})
	})

	return btnCont
}

export const initDownloadButton = async (assetId: any, assetTypeId: any, isBundle?: any) => {
	if (isBundle) {
		return
	}

	if (
		!SETTINGS.get("itemdetails.downloadButton") ||
		InvalidDownloadableAssetTypeIds.includes(assetTypeId)
	) {
		return
	}

	const canDownload = await canDownloadAsset(assetId, assetTypeId)
	if (!canDownload) {
		return
	}

	const btnCont = html` <div class="btr-download-button-container">
		<a class="btr-download-button">
			<span class="btr-icon-download"></span>
		</a>
	</div>`

	const downloadButton = btnCont.$req<HTMLAnchorElement>("a")

	/** Tries the markup, then the metadata, which does not depend on the layout. */
	const getItemName = () => {
		const heading = query(
			"#item-container .item-name-container h2, #item-details-container h1, .item-name-container h1",
		)

		return (
			heading?.textContent?.trim() || query<HTMLMetaElement>('meta[property="og:title"]')?.content || ""
		)
	}

	const download = (data: any, fileType?: any, suffix?: string) => {
		const name = formatFileName(getItemName(), assetId.toString())
		const extension = fileType || getAssetFileType(assetTypeId, data)
		const fileName = `${name}${suffix ? `_${suffix}` : ""}.${extension}`

		const blobUrl = URL.createObjectURL(new Blob([data], { type: "binary/octet-stream" }))
		startDownload(blobUrl, fileName)
		URL.revokeObjectURL(blobUrl)
	}

	const doNamedDownload = (event: Event) => {
		const target = event.currentTarget
		event.preventDefault()

		if (downloadButton.classList.contains("disabled")) {
			return
		}

		downloadButton.classList.add("disabled")
		downloadButton.classList.add("loading")

		const format = (target as HTMLElement).getAttribute("format") ?? undefined
		const suffix = (target as HTMLElement).getAttribute("suffix") ?? undefined

		if (format === "obj") {
			AssetCache.loadMesh(assetId, (mesh: any) => {
				downloadButton.classList.remove("disabled")
				downloadButton.classList.remove("loading")

				const lines: any[] = []

				lines.push("o Mesh")

				for (let i = 0, len = mesh.vertices.length; i < len; i += 3) {
					lines.push(`v ${mesh.vertices[i]} ${mesh.vertices[i + 1]} ${mesh.vertices[i + 2]}`)
				}

				lines.push("")

				for (let i = 0, len = mesh.normals.length; i < len; i += 3) {
					lines.push(`vn ${mesh.normals[i]} ${mesh.normals[i + 1]} ${mesh.normals[i + 2]}`)
				}

				lines.push("")

				for (let i = 0, len = mesh.uvs.length; i < len; i += 2) {
					lines.push(`vt ${mesh.uvs[i]} ${mesh.uvs[i + 1]}`)
				}

				lines.push("")

				// only use the first lod
				const faces = mesh.faces.subarray(mesh.lods[0] * 3, mesh.lods[1] * 3)

				for (let i = 0, len = faces.length; i < len; i += 3) {
					const a = faces[i] + 1
					const b = faces[i + 1] + 1
					const c = faces[i + 2] + 1
					lines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`)
				}

				download(lines.join("\n"), "obj", suffix)
			})
		} else {
			AssetCache.loadBuffer(
				assetId,
				{ browserAssetRequest: assetTypeId === AssetType.Audio, format: format },
				(buffer: ArrayBuffer | null) => {
					downloadButton.classList.remove("disabled")
					downloadButton.classList.remove("loading")

					if (!buffer) {
						alert("Failed to download")
						return
					}

					download(buffer, undefined, suffix)
				},
			)
		}
	}

	const assetUrl = AssetCache.toAssetUrl(assetId)

	if (assetTypeId === AssetType.Mesh) {
		const popoverTemplate = html` <div class="btr-download-popover">
			<ul>
				<li>
					<a class="btr-download" href="${assetUrl}">Download as .mesh</a>
				</li>
				<li>
					<a class="btr-download" format="obj">Download as .obj</a>
				</li>
			</ul>
		</div>`

		if (IS_DEV_MODE) {
			popoverTemplate.$req("ul").append(
				html` <li>
					<a class="btr-log-mesh">Print to console</a>
				</li>`,
			)

			btnCont.$on("click", ".btr-log-mesh", () => {
				AssetCache.loadMesh(assetId, (mesh: any) => {
					console.log(mesh)
				})
			})
		}

		downloadButton.$on("click", (event) => {
			event.preventDefault()
			event.stopPropagation()
			popoverTemplate.classList.toggle("visible")
		})

		document.$on("click", (_event) => {
			if (popoverTemplate.classList.contains("visible")) {
				popoverTemplate.classList.toggle("visible")
			}
		})

		downloadButton.after(popoverTemplate)
		btnCont.$on("click", ".btr-download", doNamedDownload)
	} else if (assetTypeId === AssetType.Head || assetTypeId === AssetType.DynamicHead) {
		downloadButton.dataset.toggle = "popover"
		downloadButton.dataset.bind = "popover-btr-download"

		const popoverTemplate = html` <div class="rbx-popover-content" data-toggle="popover-btr-download">
			<ul class="dropdown-menu" role="menu">
				<li>
					<a class="btr-download" format="avatar_meshpart_head" suffix="meshpart" href="${assetUrl}"
						>Download MeshPart</a
					>
				</li>
				<li>
					<a class="btr-download" suffix="specialmesh">Download SpecialMesh</a>
				</li>
			</ul>
		</div>`

		downloadButton.after(popoverTemplate)
		btnCont.$on("click", ".btr-download", doNamedDownload)
	} else if (AccessoryAssetTypeIds.includes(assetTypeId)) {
		if (assetTypeId <= AssetType.WaistAccessory) {
			downloadButton.dataset.toggle = "popover"
			downloadButton.dataset.bind = "popover-btr-download"

			const popoverTemplate = html` <div class="rbx-popover-content" data-toggle="popover-btr-download">
				<ul class="dropdown-menu" role="menu">
					<li>
						<a
							class="btr-download"
							format="avatar_meshpart_accessory"
							suffix="meshpart"
							href="${assetUrl}"
							>Download MeshPart</a
						>
					</li>
					<li>
						<a class="btr-download" suffix="specialmesh">Download SpecialMesh</a>
					</li>
				</ul>
			</div>`

			downloadButton.after(popoverTemplate)
			btnCont.$on("click", ".btr-download", doNamedDownload)
		} else {
			downloadButton.href = assetUrl
			downloadButton.setAttribute("format", "avatar_meshpart_accessory")
			downloadButton.$on("click", doNamedDownload)
		}
	} else {
		downloadButton.href = assetUrl
		downloadButton.$on("click", doNamedDownload)
	}

	if (downloadButton.dataset.toggle) {
		setTimeout(() => {
			injectScript.call("setupPopovers")
		}, 0)
	}

	return btnCont
}

export const initContentButton = async (assetId: any, assetTypeId: any, _isBundle?: any) => {
	if (!SETTINGS.get("itemdetails.contentButton")) {
		return
	}

	const getAssetUrl = ContainerAssetTypeIds[assetTypeId]
	if (!getAssetUrl) {
		return
	}

	const canDownload = await canDownloadAsset(assetId, assetTypeId)
	if (!canDownload) {
		return
	}

	const btnCont = html` <div class="btr-content-button-container">
		<a class="btr-content-button disabled" href="#">
			<span class="btr-icon-content"></span>
		</a>
	</div>`

	AssetCache.loadModel(assetId, (model: any) => {
		const contentUrl = getAssetUrl(model)
		const contentId = AssetCache.getAssetIdFromUrl(contentUrl)

		if (contentId) {
			btnCont.$req<HTMLAnchorElement>(">a").href = `https://www.roblox.com/library/${contentId}/` // marketplace needs full domain
			btnCont.$req(">a").classList.remove("disabled")
		}
	})

	return btnCont
}

export const robloxExperiments: Record<string, any> = {}

pageInit.www = () => {
	Navigation.init()
	SettingsModal.enable()
	watchActivityWarning()
	watchWhatsNew()
	watchUnfriendAlerts(loggedInUserPromise)
	void watchGameErrorPage()
	void watchHiddenPages()

	initReactFriends()
	initReactRobuxToCash()

	if (SETTINGS.get("gamedetails.whatAmIJoining")) {
		initWhatAmIJoining()
	}

	initAngularTemplates()

	const headWatcher = document.$watch(">head").$then()

	// A class toggle is fully reversible, so these need no reload.
	const applyBodyClasses = (body: HTMLElement) => {
		body.classList.toggle("btr-no-hamburger", SETTINGS.get("navigation.noHamburger"))
		body.classList.toggle("btr-hide-sponsored", SETTINGS.get("general.hideSponsored"))
	}

	const bodyWatcher = document.$watch(">body", applyBodyClasses).$then()

	for (const settingPath of ["navigation.noHamburger", "general.hideSponsored"] as const) {
		SETTINGS.onChange(settingPath, () => {
			if (document.body) {
				applyBodyClasses(document.body)
			}
		})
	}

	headWatcher.$watch(`meta[name="user-data"]`, (meta: any) => {
		const userId = +meta.dataset.userid

		loggedInUser = Number.isSafeInteger(userId) ? userId : -1
		loggedInUserPromise.$resolve(loggedInUser)
	})

	// The new shell has no user-data; its top bar links to your own profile by id.
	document.$watch(`#header a[href^="/users/"][href$="/profile"]`, (link: HTMLAnchorElement) => {
		const userId = Number(link.getAttribute("href")?.split("/")[2])

		if (isNewShell() && Number.isSafeInteger(userId) && userId > 0) {
			loggedInUser = userId
			loggedInUserPromise.$resolve(userId)
		}
	})

	ready(() => {
		if (!isNewShell() || !document.body.classList.contains("logged-in")) {
			loggedInUserPromise.$resolve(-1)
		} else {
			// Signed out after all, if the link never shows.
			setTimeout(() => loggedInUserPromise.$resolve(-1), 10e3)
		}
	})

	watchSettingsMenu(`a[role=menuitem][href*="/my/account"]`, () => {
		void import("@/feat/activity/panel").then(({ openActivityPanel }) =>
			openActivityPanel(loggedInUser > 0 ? loggedInUser : null),
		)
	})

	bodyWatcher
		.$watch("#navbar-robux")
		.$then()
		.$watchAll("#buy-robux-popover", (popover) => {
			const bal = popover.$find("#nav-robux-balance")
			if (!bal) {
				return
			}

			const span = html`<span
				style="display:block;opacity:0.75;font-size:small;font-weight:500;"
			></span>`
			let lastText: string | undefined

			const update = () => {
				if (!RobuxToCash.isEnabled()) {
					span.remove()
					return
				}

				const text = bal.firstChild?.textContent
				if (lastText === text) {
					return
				}

				lastText = text ?? undefined

				const amt = parseInt((text ?? "").replace(/\D/g, ""), 10)
				if (!Number.isSafeInteger(amt)) {
					return
				}

				span.textContent = RobuxToCash.convert(amt)
				bal.append(span)
				bal.style.flexDirection = "column"
			}

			new MutationObserver(update).observe(bal, { childList: true })
			update()

			// A new rate changes the cash for the same balance, so it is redrawn.
			const redraw = () => {
				lastText = undefined
				update()
			}

			SETTINGS.onChange("general.robuxToUSDRate", redraw)
			SETTINGS.onChange("general.robuxToCashCustom", redraw)
		})

	if (SETTINGS.get("general.fastSearch")) {
		try {
			btrFastSearch.init()
		} catch (ex) {
			console.error(ex)
		}
	}

	// Roblox's purchase dialogs and its Send Robux list can open on any page.
	void loggedInUserPromise.then((userId) => {
		if (userId <= 0) {
			return
		}

		if (SETTINGS.get("catalog.robuxAfterPurchase")) {
			initRobuxAfterPurchase(userId)
		}

		if (SETTINGS.get("general.sendRobux")) {
			initSendRobuxSheet(userId)
		}
	})

	if (SETTINGS.get("catalog.buyWithoutReload")) {
		void loggedInUserPromise.then((userId) => userId > 0 && initBuyWithoutReload(userId))
	}

	// Registered even when the setting is off, so turning it on needs no reload.
	injectScript.call("voiceStatus")

	void btrVoiceStatus.init()
	void initPrivacyToggles()

	if (SETTINGS.get("home.hideFriendActivity")) {
		injectScript.call("hideFriendActivity")
	}

	if (SETTINGS.get("avatar.removeAccessoryLimits")) {
		injectScript.call("removeAccessoryLimits")
	}

	const applyChatSettings = () => {
		const hidden = SETTINGS.get("general.hideChat")
		const minimized = !hidden && SETTINGS.get("general.smallChatButton")

		document.body?.classList.toggle("btr-hide-chat", hidden)
		document.body?.classList.toggle("btr-minimize-chat", minimized)
	}

	/** Open chats sit against the full width even when the list collapses, and :has() can't nest. */
	const watchChatCollapse = (root: HTMLElement) => {
		const update = () => {
			const list = root.querySelector(":scope > section")
			root.classList.toggle("btr-chat-collapsed", !!list && list.childElementCount < 2)
		}

		new MutationObserver(update).observe(root, { childList: true, subtree: true })
		update()
	}

	// Not an eager hook: it queries the DOM, which is empty at document_start.
	if (SETTINGS.get("general.fixChatMessages")) {
		injectScript.call("fixChatMessages")
	}

	if (SETTINGS.get("general.chatSearch") && !SETTINGS.get("general.hideChat")) {
		injectScript.call("chatConversationIds")
		startChatSearch()
	}

	bodyWatcher.$watch("#chat-container", applyChatSettings)
	bodyWatcher.$watchAll(
		".react-chat-root",
		(root: HTMLElement) => {
			applyChatSettings()
			watchChatCollapse(root)
		},
		{ continuous: true },
	)

	SETTINGS.onChange("general.hideChat", applyChatSettings)
	SETTINGS.onChange("general.smallChatButton", applyChatSettings)

	applyChatSettings()

	// Every presence Roblox's page or a feature asks for feeds the profile's last seen.
	const recordSeen = (presences: unknown[]) => {
		if (SETTINGS.get("profile.lastSeen")) {
			recordPresences(presences)
		}
	}

	onRobloxResponse(
		(url) => url.includes("presence.roblox.com/v1/presence/users"),
		(json) => {
			const presences = listOf(json, "userPresences", readPresence) ?? []
			presenceCache.remember(presences)
			recordSeen(presences)
		},
	)
	presenceCache.onFetched(recordSeen)

	// Declining every request at once has no other person: 0.
	injectScript.listen("ownFriendAction", (otherId, action) => {
		if (
			(isId(otherId) || otherId === 0) &&
			isOneOf(action, FRIEND_ACTIONS) &&
			SETTINGS.get("profile.friendLog")
		) {
			backgroundScript.send("ownFriendAction", { otherId, action })
		}
	})

	injectScript.listen("robloxPresenceLive", (presences, starts) => {
		// Each presence is checked field by field where it is recorded.
		if (
			Array.isArray(presences) &&
			presences.length <= 1000 &&
			(starts === undefined || isRecord(starts)) &&
			SETTINGS.get("profile.lastSeen")
		) {
			recordPresences(presences, starts)
		}
	})

	injectScript.listen("robloxFriendshipLive", (notifications: unknown) => {
		const TYPES = [
			"FriendshipCreated",
			"FriendshipDestroyed",
			"FriendshipRequested",
			"FriendshipDeclined",
		]

		if (
			!Array.isArray(notifications) ||
			notifications.length > 50 ||
			!SETTINGS.get("profile.friendLog")
		) {
			return
		}

		// Only what the friend log reads, each checked.
		const valid = notifications
			.filter(
				(notification) =>
					isRecord(notification) &&
					TYPES.includes(notification.Type as string) &&
					isRecord(notification.EventArgs) &&
					isId(notification.EventArgs.UserId1) &&
					isId(notification.EventArgs.UserId2),
			)
			.map((notification: any) => ({
				Type: notification.Type,
				EventArgs: {
					UserId1: notification.EventArgs.UserId1,
					UserId2: notification.EventArgs.UserId2,
				},
			}))

		if (valid.length) {
			backgroundScript.send("friendshipLive", valid)
		}
	})

	injectScript.listen("populateExperiment", (experiment, key, value) => {
		if (!isKey(experiment) || !isKey(key)) {
			return
		}

		robloxExperiments[experiment] ??= {}
		robloxExperiments[experiment][key] = value
		recordExperimentPage(experiment)

		if (typeof SettingsModal !== "undefined") {
			SettingsModal.robloxExperimentsChanged()
		}
	})

	injectScript.call("experiments")

	if (SETTINGS.get("general.quickPlay")) {
		initQuickPlay(loggedInUserPromise)
	}

	if (SETTINGS.get("profile.pinnedFriends")) {
		void loggedInUserPromise.then(initPinnedFriends)
	}
}
