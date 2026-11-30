import { onDomChanged, type DomListener } from "@/dom/util"
import { field } from "@/api/check"
import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { initContentButton } from "@/features/assetTools/contentButton"
import { initDownloadButton } from "@/features/assetTools/downloadButton"
import { initExplorer } from "@/features/assetTools/explorer"
import { RobloxApi } from "@/api/RobloxApi"
import { find } from "@/dom/query"
import { on } from "@/dom/events"

// The store is a single page app, so its asset page is opened and closed as the address changes.

const RIPPLE_TIME = 1e3
const ASSET_PATH = /\/(?:marketplace|store)\/asset\/(\d+)/i
const GET_ASSET = `button[data-testid="getAsset"],button[data-testid="PLAYWRIGHT_getAsset"]`

type ButtonName = "content" | "download" | "explorer"
type ButtonPromise = Promise<HTMLElement | undefined>

/** Roblox's material ripple, which its own buttons have and ours would lack. */
const addRipple = (elem: HTMLElement | null, atPointer = false) => {
	if (!elem) {
		return
	}

	on(elem, "mousedown", (event: MouseEvent) => {
		const ripple = html`<div class="btr-replica-ripple"></div>`
		elem.append(ripple)
		setTimeout(() => ripple.remove(), RIPPLE_TIME)

		if (atPointer) {
			const rect = elem.getBoundingClientRect()
			ripple.style.left = `${event.clientX - rect.x}px`
			ripple.style.top = `${event.clientY - rect.y}px`
		}
	})
}

class AssetDetailsPage {
	assetId: number | null
	assetTypeId: number | null = null
	buttons: Partial<Record<ButtonName, HTMLElement>> = {}
	anchor: ParentNode | null = null
	listener: DomListener | null
	contentPromise: ButtonPromise | null = null
	downloadPromise: ButtonPromise | null = null
	explorerPromise: ButtonPromise | null = null

	constructor(assetId: number) {
		this.assetId = assetId

		void RobloxApi.economy.getAssetDetails(assetId).then((json) => {
			if (this.assetId !== assetId) {
				return
			}
			const type = field(json, "AssetTypeId")
			this.assetTypeId = typeof type === "number" ? type : null

			this.updateButtons()
		})

		this.listener = onDomChanged(() => {
			this.updateAnchor()
		})

		this.updateAnchor()
	}

	addButton(name: ButtonName, elem: HTMLElement | undefined) {
		if (!elem) {
			return
		}

		this.buttons[name] = elem
		addRipple(find(elem, ">a"))

		this.updateButtons()
	}

	updateButtons() {
		const { assetId, assetTypeId } = this

		if (!assetId || !assetTypeId) {
			return
		}

		if (!this.contentPromise) {
			this.contentPromise = initContentButton(assetId, assetTypeId)
			void this.contentPromise.then((elem) => this.addButton("content", elem))
		}

		if (!this.downloadPromise) {
			this.downloadPromise = initDownloadButton(assetId, assetTypeId)
			void this.downloadPromise.then((elem) => this.addButton("download", elem))
		}

		if (!this.explorerPromise) {
			this.explorerPromise = initExplorer(assetId, assetTypeId)
			void this.explorerPromise.then((elem) => this.addButton("explorer", elem))
		}

		this.anchor?.prepend(
			...[this.buttons.content, this.buttons.download, this.buttons.explorer].filter(
				(x): x is HTMLElement => !!x,
			),
		)
	}

	updateAnchor() {
		const anchor = document.querySelector(GET_ASSET)?.parentNode || null
		if (anchor === this.anchor) {
			return
		}

		this.anchor = anchor
		this.updateButtons()
	}

	close() {
		this.listener?.disconnect()

		this.assetId = null
		this.assetTypeId = null

		this.listener = null
		this.anchor = null

		void this.explorerPromise?.then((btn) => btn?.remove())
		void this.downloadPromise?.then((btn) => btn?.remove())
		void this.contentPromise?.then((btn) => btn?.remove())

		this.explorerPromise = null
		this.downloadPromise = null
		this.contentPromise = null
	}
}

let current: { assetId: number; page: AssetDetailsPage } | null = null

const stateChanged = () => {
	const assetId = Number.parseInt(location.pathname.match(ASSET_PATH)?.[1] ?? "", 10)

	if (current?.assetId === assetId) {
		return
	}

	current?.page.close()
	current = assetId ? { assetId, page: new AssetDetailsPage(assetId) } : null
}

/** Content, download and explorer buttons on a Creator Store asset's page. */
export const createStoreFeature = defineFeature({
	id: "createStore",
	pages: "create_store",
	page: { name: "marketplacePageChanged", eager: true },
	live: false,
	async run(ctx) {
		ctx.on(document, "mouseover", (event) => {
			const item =
				event.target instanceof Element
					? event.target.closest<HTMLElement>(".btr-download-popover li")
					: null

			if (item && !item.dataset["btrAddedRipple"]) {
				item.dataset["btrAddedRipple"] = "true"
				addRipple(item, true)
			}
		})

		if (!(await ctx.waitFor("body"))) {
			return
		}

		stateChanged()
		ctx.on(window, "popstate", stateChanged)
		// The page world says when the store's router moves; its listener can't be taken back.
		injectScript.listen("stateChange", stateChanged)
	},
})
