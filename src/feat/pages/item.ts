import type { Feature } from "@/core/features/define"
import { itemHoverPreviewFeature } from "@/feat/assetTools/hoverPreview"
import { hiddenItemPageFeature } from "@/feat/hiddenPages/itemPage"
import {
	itemContentButtonFeature,
	itemDownloadButtonFeature,
	itemExplorerButtonFeature,
} from "@/feat/itemDetails/assetButtons"
import { itemDatesFeature } from "@/feat/itemDetails/dates"
import { itemFavoriteCountFeature } from "@/feat/itemDetails/favoriteCount"
import { itemDetailsHooksFeature } from "@/feat/itemDetails/hooks"
import { itemLegacyCashFeature } from "@/feat/itemDetails/legacyCash"
import { itemPreviewerFeature } from "@/feat/itemDetails/previewer"
import { itemSalesFeature } from "@/feat/itemDetails/sales"
import { itemFactsFeature } from "@/feat/itemFacts"
import { privateGamePassFeature } from "@/feat/privateGames/gamePass"

// Item and hidden item pages, run from js/pages/item.js; each list starts in order.

export const itemdetails = [
	itemHoverPreviewFeature,
	itemDetailsHooksFeature,
	privateGamePassFeature,
	itemFactsFeature,
	itemFavoriteCountFeature,
	itemSalesFeature,
	itemDatesFeature,
	itemPreviewerFeature,
	itemExplorerButtonFeature,
	itemDownloadButtonFeature,
	itemContentButtonFeature,
	itemLegacyCashFeature,
] as const satisfies readonly Feature<string, "itemdetails">[]

export const hiddenitem = [hiddenItemPageFeature] as const satisfies readonly Feature<string, "hiddenitem">[]
