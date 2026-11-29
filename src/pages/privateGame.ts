import { pageInit } from "@/core/page"
import { onPageLoad } from "@/pages/common"
import { renderPrivateGame } from "@/feat/privateGames/page"

// /private-games/<placeId>: our page for a game Roblox won't show, on an
// address Roblox answers with its error page. See src/feat/privateGames.

pageInit.privategame = () => {
	onPageLoad((placeIdString: string) => {
		const placeId = Number.parseInt(placeIdString, 10)

		if (Number.isSafeInteger(placeId) && placeId > 0) {
			void renderPrivateGame(placeId)
		}
	})
}
