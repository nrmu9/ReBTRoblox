import { api, orNull } from "@/api"
import { pageSignal } from "@/runtime/page"

// Asked once per page by every feature that needs them; a failed ask is tried again.
const perPage = <T>(load: (userId: number) => Promise<T | null>) => {
	let page: AbortSignal | null = null
	const kept = new Map<number, Promise<T | null>>()

	return (userId: number): Promise<T | null> => {
		if (page !== pageSignal()) {
			page = pageSignal()
			kept.clear()
		}

		let found = kept.get(userId)

		if (!found) {
			const asked = load(userId)
			found = asked
			kept.set(userId, asked)
			void asked.then((value) => value === null && kept.get(userId) === asked && kept.delete(userId))
		}

		return found
	}
}

/** Null when Roblox didn't answer. */
export const canViewInventory = perPage((userId) => orNull(api.inventory.canView({ userId })))

export const avatarOf = perPage((userId) => orNull(api.avatar.ofUser({ userId })))
