import type { Feature } from "@/runtime/define"
import { itemHoverPreviewFeature } from "@/features/assetTools/hoverPreview"
import { hiddenItemPageFeature } from "@/features/hiddenPages/itemPage"
import {
	itemContentButtonFeature,
	itemDownloadButtonFeature,
	itemExplorerButtonFeature,
} from "@/features/itemDetails/assetButtons"
import { itemDatesFeature } from "@/features/itemDetails/dates"
import { itemHideButtonFeature } from "@/features/hiding/itemButton"
import { itemFavoriteCountFeature } from "@/features/itemDetails/favoriteCount"
import { itemDetailsHooksFeature } from "@/features/itemDetails/hooks"
import { itemLegacyCashFeature } from "@/features/itemDetails/legacyCash"
import { itemPreviewerFeature } from "@/features/itemDetails/previewer"
import { itemSalesFeature } from "@/features/itemDetails/sales"
import { badgeStatsFeature } from "@/features/itemDetails/badgeStats"
import { itemFactsFeature } from "@/features/itemFacts"
import { privateGamePassFeature } from "@/features/privateGames/gamePass"

// Item and hidden item pages, run from js/pages/item.js. Each list starts in order.

export const itemdetails = [
	itemHoverPreviewFeature,
	itemDetailsHooksFeature,
	privateGamePassFeature,
	itemFactsFeature,
	itemFavoriteCountFeature,
	itemSalesFeature,
	itemDatesFeature,
	badgeStatsFeature,
	itemPreviewerFeature,
	itemExplorerButtonFeature,
	itemDownloadButtonFeature,
	itemContentButtonFeature,
	itemHideButtonFeature,
	itemLegacyCashFeature,
] as const satisfies readonly Feature<string, "itemdetails">[]

export const hiddenitem = [hiddenItemPageFeature] as const satisfies readonly Feature<string, "hiddenitem">[]
