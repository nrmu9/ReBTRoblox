import { pageInit } from "@/core/page"
import { onPageLoad } from "@/pages/common"
import { renderHiddenItem } from "@/feat/hiddenPages/itemPage"

pageInit.hiddenitem = () => {
	onPageLoad((kind: string, idString: string) => {
		const id = Number.parseInt(idString, 10)

		if (Number.isSafeInteger(id) && id > 0) {
			void renderHiddenItem({ type: kind.toLowerCase() === "bundles" ? "Bundle" : "Asset", id })
		}
	})
}
