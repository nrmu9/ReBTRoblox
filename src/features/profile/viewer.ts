import type { FeatureContext } from "@/runtime/define"
import { asUserId, type UserId } from "@/api/ids"
import { loggedInUserPromise } from "@/runtime/user"

export interface Viewer {
	me: UserId
	/** Whose page it is. */
	userId: UserId
	own: boolean
}

/** The friends page's open tab. Rayward's filter adds a query to the hash. */
export const onFriendsPageTab = (tab: "friends" | "following", hash = location.hash): boolean =>
	hash ? new RegExp(`^#!/${tab}([/?]|$)`, "i").test(hash) : tab === "friends"

/** Who is looking at whose profile, or null when signed out, on a bad id, or once aborted. */
export const profileViewer = async ({ params, signal }: FeatureContext): Promise<Viewer | null> => {
	const userId = asUserId(Number(params[0]))
	const me = await loggedInUserPromise

	return userId !== null && me > 0 && !signal.aborted ? { me, userId, own: me === userId } : null
}

/** The same for a friends list. /users/friends has no id and is your own. */
export const friendsViewer = async ({ params, signal }: FeatureContext): Promise<Viewer | null> => {
	const me = await loggedInUserPromise
	const userId = params[0] === undefined ? me : asUserId(Number(params[0]))

	return me > 0 && userId !== null && !signal.aborted ? { me, userId, own: me === userId } : null
}
