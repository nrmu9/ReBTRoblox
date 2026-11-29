import { pageInit } from "@/core/page"
import { onPageLoad } from "@/pages/common"
import { renderPrivateGame } from "@/feat/privateGames/page"

pageInit.privategame = () => {
	onPageLoad((placeIdString: string) => {
		const placeId = Number.parseInt(placeIdString, 10)

		if (Number.isSafeInteger(placeId) && placeId > 0) {
			void renderPrivateGame(placeId)
		}
	})
}
