import { pageInit } from "@/core/page"
import { SETTINGS } from "@/feat/settings"
import { addFriendListButtons } from "@/feat/quickRemove"
import { initFriendsPageExtras } from "@/feat/profile/extras"
import { loggedInUserPromise } from "@/pages/common"

pageInit.friends = () => {
	if (SETTINGS.get("general.quickRemove")) {
		void loggedInUserPromise.then((userId) => userId > 0 && addFriendListButtons(userId))
	}

	// Whose friends these are: the id in the address, or yours without one.
	const userId = Number(/^\/users\/(\d+)\/friends/i.exec(location.pathname)?.[1]) || null
	void loggedInUserPromise.then((me) => me > 0 && initFriendsPageExtras(me, userId))
}
