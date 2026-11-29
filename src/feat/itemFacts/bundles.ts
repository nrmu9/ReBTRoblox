import { html } from "@/core/html"
import { getJson } from "@/core/util"
import { formatUrlName } from "@/pages/common"
import { getIcons } from "@/feat/privateGames/data"
import { type Named, parseBundles } from "@/feat/itemFacts/parse"
import type { ShowFact } from "@/feat/itemFacts/rows"

/** More would crowd the details list, and items in more than a few bundles are rare. */
const MAX_BUNDLES = 10

const bundleLink = (bundle: Named, icon: string | undefined) => {
	const link = html`<a
		class="btr-item-fact-link text-link"
		href="/bundles/${bundle.id}/${formatUrlName(bundle.name)}"
		title="${bundle.name}"
		><span class="btr-item-fact-thumb radius-small"></span
		><span class="text-truncate-end text-no-wrap">${bundle.name}</span></a
	>`

	if (icon) {
		link.$req(".btr-item-fact-thumb").append(html`<img src="${icon}" alt="" />`)
	}

	return link
}

export const showBundles = async (assetId: number, show: ShowFact) => {
	const bundles = parseBundles(
		await getJson(`https://catalog.roblox.com/v1/assets/${assetId}/bundles?limit=${MAX_BUNDLES}`),
	)

	if (!bundles.length) {
		return
	}

	const icons = await getIcons(
		"bundles/thumbnails",
		"bundleIds",
		bundles.map((bundle) => bundle.id),
	)

	const list = html`<span class="btr-item-fact-list"></span>`
	list.append(...bundles.map((bundle) => bundleLink(bundle, icons.get(bundle.id))))

	show("bundle", bundles.length > 1 ? "Bundles" : "Bundle", list)
}
