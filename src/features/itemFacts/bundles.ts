import { html } from "@/dom/html"
import { api, orNull } from "@/api"
import { formatUrlName } from "@/util"
import { getIcons } from "@/features/privateGames/data"
import type { Named } from "@/features/itemFacts/parse"
import type { ShowFact } from "@/features/itemFacts/rows"
import { req } from "@/dom/query"
import type { AssetId } from "@/api/ids"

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
		req(link, ".btr-item-fact-thumb").append(html`<img src="${icon}" alt="" />`)
	}

	return link
}

export const showBundles = async (assetId: AssetId, show: ShowFact) => {
	const page = await orNull(api.catalog.bundlesWith({ assetId, limit: MAX_BUNDLES }))
	const bundles = page?.items ?? []

	if (!bundles.length) {
		return
	}

	const icons = await getIcons(
		"BundleThumbnail",
		bundles.map((bundle) => bundle.id),
	)

	const list = html`<span class="btr-item-fact-list"></span>`
	list.append(...bundles.map((bundle) => bundleLink(bundle, icons.get(bundle.id))))

	show("bundle", bundles.length > 1 ? "Bundles" : "Bundle", list)
}
