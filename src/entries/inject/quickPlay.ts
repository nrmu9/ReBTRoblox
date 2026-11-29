import type { InjectedTable } from "@/entries/inject/functions"
import { isId, isKey } from "@/core/pageInput"

// The same launcher Roblox's own Play buttons use, so its loading dialog and install prompt show.
export const quickPlayFunctions = {
	quickPlayJoin: (placeId: number) => {
		if (isId(placeId)) {
			Roblox.GameLauncher.joinMultiplayerGame(placeId, true)
		}
	},
	quickPlayJoinPrivate: (placeId: number, accessCode: string) => {
		if (isId(placeId) && isKey(accessCode, 100)) {
			Roblox.GameLauncher.joinPrivateGame(placeId, accessCode, null)
		}
	},
} satisfies InjectedTable
