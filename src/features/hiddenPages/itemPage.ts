import { defineFeature, type FeatureContext } from "@/runtime/define"
import { html } from "@/dom/html"
import { formatNumber, formatUrlName } from "@/util"
import { clockFormat } from "@/util/clock"
import { SETTINGS } from "@/platform/settings"
import { anItemPage } from "@/features/privateGames/gamePass"
import { applyPageStyles } from "@/features/privateGames/styles"
import { getHiddenItem, getItemThumbnail, ownsItem } from "@/features/hiddenPages/data"
import { isItemListed } from "@/features/hiddenPages/listed"
import { type Creator, type HiddenItemInfo, assetTypeName, elsewhereUrl } from "@/features/hiddenPages/parse"
import { type ItemRef, itemPath, itemRef } from "@/features/hiddenPages/paths"
import { hideErrorPage, showErrorPage, showLoading } from "@/features/hiddenPages/errorPage"
import { dateFormat } from "@/util/date"
import { req } from "@/dom/query"
import { on } from "@/dom/events"
import { mountItemPreviewer } from "@/features/itemDetails/previewer"
import { CreatorType } from "@/api/enums"
import { readUnknown } from "@/util/unknown"

const creatorLink = (creator: Creator) => {
	const link = html`<a
		class="text-name"
		href="${creator.type === CreatorType.Group ? `/communities/${creator.id}` : `/users/${creator.id}/profile`}"
		>${creator.name}</a
	>`

	// Roblox's verified badge is a check drawn over a backplate.
	if (creator.hasVerifiedBadge) {
		link.append(
			html`<span class="btr-hidden-verified" aria-label="Verified" role="img"
				><span class="icon icon-filled-verified-backplate content-system-emphasis"></span
				><span class="icon icon-filled-verified-check"></span
			></span>`,
		)
	}

	return link
}

const field = (label: string, value: string | Node) => {
	const row = html`<div class="clearfix item-field-container">
		<div class="text-label text-overflow field-label">${label}</div>
		<span class="field-content"></span>
	</div>`

	req(row, ".field-content").append(value)
	return row
}

const formatDate = (time: number) => dateFormat(new Date(time), `MMM DD, YYYY ${clockFormat(true)}`)

const priceInfo = (info: HiddenItemInfo, owned: boolean) =>
	info.forSale && info.price !== null
		? html`<div class="icon-text-wrapper clearfix icon-robux-price-container">
				<span class="icon-robux-16x16"></span>
				<span class="text-robux-lg">${info.price ? formatNumber(info.price) : "Free"}</span>
			</div>`
		: html`<span class="text-label">${owned ? "Owned" : "Off Sale"}</span>`

const statusBox = (moderated: boolean) =>
	html`<div class="btr-hidden-status radius-medium">
		<span
			class="icon ${moderated ? "icon-regular-triangle-exclamation" : "icon-regular-circle-i"}"
		></span>
		<span class="text-label-medium"
			>${
				moderated
					? "This item was moderated for breaking Roblox's Community Standards"
					: "This item isn't available in the Marketplace"
			}</span
		>
	</div>`

const noImage = (moderated: boolean) =>
	html`<div class="btr-hidden-no-image content-muted">
		<span
			class="icon ${moderated ? "icon-regular-circle-slash" : "icon-regular-circle-i"} size-1000"
		></span>
		<span class="text-body-medium">${moderated ? "Image removed" : "No image"}</span>
	</div>`

const buildPage = (
	item: ItemRef,
	info: HiddenItemInfo,
	thumbnail: { url: string; blocked: boolean } | null,
	owned: boolean,
) => {
	const name = info.name || (item.type === "Bundle" ? "Bundle" : "Item")
	const moderated = info.moderated === true || thumbnail?.blocked === true

	const page = html`<div id="item-container" class="section page-content library-item btr-hidden-item">
		<div class="section-content top-section remove-panel">
			<div class="border-bottom item-name-container">
				<h1>${name}</h1>
				<div class="btr-hidden-byline"><span class="text-label">By </span></div>
			</div>
			<div class="item-thumbnail-container">
				<div
					id="AssetThumbnail"
					class="asset-thumb-container thumbnail-holder thumbnail-Small three-dee-static"
				>
					<span class="thumbnail-span"></span>
				</div>
			</div>
			<div id="item-details" class="item-details">
				<div class="clearfix price-container">
					<div class="price-container-text">
						<div class="text-label field-label price-label">Price</div>
						<div class="price-info"></div>
					</div>
				</div>
			</div>
		</div>
	</div>`

	page.dataset["itemId"] = String(item.id)
	page.dataset["itemName"] = name

	const byline = req(page, ".btr-hidden-byline")

	if (info.creator?.name) {
		req(byline, ".text-label").append(creatorLink(info.creator))
	} else {
		byline.remove()
	}

	if (owned) {
		req(page, ".item-name-container").append(
			html`<div class="text-label-medium content-default btr-hidden-owned">
				<span class="icon icon-regular-circle-check"></span> You own this item
			</div>`,
		)
	}

	const image = thumbnail?.url ?? info.thumbnail
	const holder = req(page, ".thumbnail-span")

	if (image) {
		const img = html`<img src="${image}" alt="${name}" />`
		on(img, "error", () => img.replaceWith(noImage(moderated)), { once: true })
		holder.append(img)
	} else {
		holder.append(noImage(moderated))
	}

	req(page, ".price-info").append(priceInfo(info, owned))
	// A blocked picture only means the picture was taken down.
	req(page, ".price-container").after(statusBox(info.moderated === true))

	const details = req(page, "#item-details")
	const type = item.type === "Bundle" ? "Bundle" : assetTypeName(info.assetTypeId)

	if (type) {
		details.append(field("Type", type))
	}

	if (info.limited) {
		details.append(field("Limited", info.limited === "Limited U" ? "Limited Unique" : "Limited"))
	}

	if (info.created) {
		details.append(field("Created", formatDate(info.created)))
	}

	if (info.updated) {
		details.append(field("Updated", formatDate(info.updated)))
	}

	if (info.description) {
		const description = field("Description", "")
		description.classList.add("toggle-target")
		req(description, ".field-content").replaceWith(
			html`<p class="field-content description-content">${info.description}</p>`,
		)
		details.append(description)
	}

	return page
}

let rendered: string | null = null

export const renderHiddenItem = async (item: ItemRef, ctx: FeatureContext) => {
	const key = `${item.type}:${item.id}`

	if (rendered === key) {
		return
	}
	rendered = key

	if (!SETTINGS.get("itemdetails.hiddenItems")) {
		showErrorPage()
		return
	}

	showLoading()

	const [info, listed] = await Promise.all([getHiddenItem(item), isItemListed(item)])

	if (listed) {
		location.replace(itemPath(item))
		return
	}

	const elsewhere = item.type === "Asset" && info ? elsewhereUrl(item.id, info.assetTypeId) : null

	if (elsewhere) {
		location.replace(elsewhere)
		return
	}

	if (!info) {
		showErrorPage()
		return
	}

	const [thumbnail, owned] = await Promise.all([
		getItemThumbnail(item),
		ownsItem(item),
		applyPageStyles("item", anItemPage),
	])

	const page = buildPage(item, info, thumbnail, owned)

	document.title = `${info.name || "Item"} - Roblox`
	history.replaceState(
		readUnknown(history, "state"),
		"",
		`${location.pathname.replace(/(\/hidden-(?:catalog|bundles)\/\d+).*$/i, "$1")}/${formatUrlName(info.name)}${location.search}${location.hash}`,
	)

	hideErrorPage(page)

	const moderated = info.moderated === true || thumbnail?.blocked === true

	// Same previewer as a listed item's page. initPreview skips types it can't show.
	if (
		item.type === "Asset" &&
		info.assetTypeId !== null &&
		!moderated &&
		ctx.settings.get("itemdetails.enabled")
	) {
		const thumbnail = req(page, ".item-thumbnail-container")

		mountItemPreviewer(
			ctx,
			{ kind: "Asset", id: item.id, assetTypeId: info.assetTypeId },
			() => thumbnail.parentElement,
			() => rendered === key,
		)
	}
}

/** Not gated by a setting. With itemdetails.hiddenItems off it shows Roblox's error page. */
export const hiddenItemPageFeature = defineFeature({
	id: "hiddenItemPage",
	pages: "hiddenitem",
	live: false,
	run(ctx) {
		const id = Number.parseInt(ctx.params[1] ?? "", 10)

		if (Number.isSafeInteger(id) && id > 0) {
			void renderHiddenItem(
				itemRef(ctx.params[0]?.toLowerCase() === "bundles" ? "Bundle" : "Asset", id),
				ctx,
			)
		}
	},
})
