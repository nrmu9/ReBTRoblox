import { thumbnails } from "@/api/cache"
import { field, isRecord } from "@/api/check"
import { html } from "@/dom/html"
import { defineFeature } from "@/runtime/define"
import { waitFor } from "@/dom/watch"
import { formatNumber, formatUrlName, getJson } from "@/util"
import { RobloxApi } from "@/api/RobloxApi"
import { getIcons } from "@/features/privateGames/data"
import { passPlace } from "@/features/privateGames/store"
import { applyPageStyles, rememberPageStyles } from "@/features/privateGames/styles"
import { loggedInUserPromise } from "@/runtime/user"
import { req } from "@/dom/query"

// A pass of a game Roblox won't show gets its error page, but its product info still answers.

const ERROR_CONTENT = "#content > .request-error-page-content"
const ITEM_PAGE = "#content > #item-container:not(.btr-private-pass)"

interface PassInfo {
	name: string
	description: string
	price: number | null
	iconId: number | null
	creator: { id: number; name: string; type: "User" | "Group" } | null
}

const num = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null
const text = (value: unknown): string => (typeof value === "string" ? value : "")

const getPassInfo = async (passId: number): Promise<PassInfo | null> => {
	const info = await RobloxApi.gamepasses.getGamepassProductInfo(passId).catch(() => null)

	if (!isRecord(info) || num(info["TargetId"]) !== passId) {
		return null
	}

	const creatorId = num(field(info, "Creator", "CreatorTargetId"))

	return {
		name: text(info["Name"]),
		description: text(info["Description"]),
		price: info["IsForSale"] ? (num(info["PriceInRobux"]) ?? 0) : null,
		iconId: num(info["IconImageAssetId"]) || null,
		creator: creatorId
			? {
					id: creatorId,
					name: text(field(info, "Creator", "Name")),
					type: field(info, "Creator", "CreatorType") === "Group" ? "Group" : "User",
				}
			: null,
	}
}

const ownsPass = async (passId: number): Promise<boolean> => {
	const userId = await loggedInUserPromise
	return (
		(await getJson(
			`https://inventory.roblox.com/v1/users/${userId}/items/GamePass/${passId}/is-owned`,
		)) === true
	)
}

// A badge page is an item page too, and every account has a badge to read one off.
export const anItemPage = async (): Promise<string | null> => {
	const userId = await loggedInUserPromise
	const json = await getJson(`https://badges.roblox.com/v1/users/${userId}/badges?limit=10&sortOrder=Desc`)
	const data = field(json, "data")
	const badgeId = num(Array.isArray(data) ? field(data[0], "id") : undefined)
	return badgeId ? `/badges/${badgeId}` : null
}

const iconOf = async (assetId: number | null): Promise<string | null> => {
	if (!assetId) {
		return null
	}
	const thumb = await thumbnails.lookup({ type: "Asset", id: assetId, size: "420x420" })
	return thumb?.imageUrl || null
}

const creatorLink = (creator: NonNullable<PassInfo["creator"]>) =>
	html`<a
		class="text-name"
		href="${
			creator.type === "Group"
				? `https://www.roblox.com/communities/${creator.id}`
				: `https://www.roblox.com/users/${creator.id}/profile`
		}"
		>${creator.name}</a
	>`

const relatedGame = async (passId: number) => {
	const place = passPlace(passId)

	if (!place) {
		return null
	}

	const icon = (await getIcons("GameIcon", [place.universeId])).get(place.universeId)
	const href = `/private-games/${place.placeId}/${formatUrlName(place.name)}`

	const related = html`<div class="related-asset-container">
		<div class="asset-info">
			<p class="preview-text small font-caption-body">
				Use this Pass in:${" "}
				<a class="text-name text-overflow font-caption-body" href="${href}">${place.name}</a>
			</p>
		</div>
		<div class="asset-thumbnail"><a href="${href}"></a></div>
	</div>`

	if (icon) {
		req(related, ".asset-thumbnail a").append(html`<img alt="${place.name}" src="${icon}" />`)
	}

	return related
}

const buildPage = (passId: number, pass: PassInfo, icon: string | null, owned: boolean) => {
	const page = html`<div id="item-container" class="section page-content library-item btr-private-pass">
		<div class="section-content top-section remove-panel">
			<div class="border-bottom item-name-container">
				<h1>${pass.name}</h1>
				<div><span class="text-label">By </span></div>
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
					<div class="action-button btr-private-pass-status"></div>
				</div>
				<div class="clearfix item-type-field-container">
					<div class="text-label text-overflow field-label">Type</div>
					<span class="field-content">Pass</span>
				</div>
			</div>
		</div>
	</div>`

	page.dataset["itemId"] = String(passId)

	if (pass.creator) {
		req(page, ".item-name-container .text-label").append(creatorLink(pass.creator))
	}

	if (icon) {
		req(page, ".thumbnail-span").append(html`<img src="${icon}" alt="${pass.name}" />`)
	}

	req(page, ".price-info").append(
		pass.price === null
			? html`<span class="text-label">Off Sale</span>`
			: html`<div class="icon-text-wrapper clearfix icon-robux-price-container">
					<span class="icon-robux-16x16"></span>
					<span class="text-robux-lg">${pass.price ? formatNumber(pass.price) : "Free"}</span>
				</div>`,
	)

	if (owned) {
		req(page, ".btr-private-pass-status").append(
			html`<span class="text-label-medium content-default"
				><span class="icon icon-regular-circle-check"></span> You own this pass</span
			>`,
		)
	} else {
		req(page, ".btr-private-pass-status").append(
			html`<button type="button" class="btn-fixed-width-lg btn-primary-lg" disabled>Buy</button>`,
		)
		req(page, ".price-container-text").append(
			html`<div class="item-first-line btr-private-pass-note">
				This pass's game isn't available, so it can't be bought here.
			</div>`,
		)
	}

	if (pass.description) {
		req(page, "#item-details").append(
			html`<div class="clearfix toggle-target item-field-container">
				<div class="text-label text-overflow field-label">Description</div>
				<p class="field-content description-content">${pass.description}</p>
			</div>`,
		)
	}

	return page
}

let renderedPass: number | null = null

const renderGamePass = async (passId: number, signal: AbortSignal) => {
	if (renderedPass === passId) {
		return
	}
	renderedPass = passId

	const pass = await getPassInfo(passId)

	if (!pass) {
		return
	}

	const [icon, owned, related] = await Promise.all([
		iconOf(pass.iconId),
		ownsPass(passId),
		relatedGame(passId),
		applyPageStyles("item", anItemPage),
	])

	const page = buildPage(passId, pass, icon, owned)

	if (related) {
		const thumb = req(page, "#AssetThumbnail")
		thumb.setAttribute("has-related-info", "")
		thumb.append(related)
	}

	document.title = `${pass.name} - Roblox`

	void waitFor(ERROR_CONTENT, { signal }).then((error) => error?.replaceWith(page))
}

/** Not one of the item page features: it works with them off. */
export const privateGamePassFeature = defineFeature({
	id: "privateGamePass",
	settings: "itemdetails.privateGamePasses",
	pages: "itemdetails",
	live: false,
	run(ctx) {
		const [category, itemId] = ctx.params

		ctx.watch(ITEM_PAGE, () => rememberPageStyles("item"), { once: true })

		if (category === "game-pass") {
			ctx.watch(
				ERROR_CONTENT,
				() => void renderGamePass(Number.parseInt(itemId ?? "", 10), ctx.signal),
				{
					once: true,
				},
			)
		}
	},
})
