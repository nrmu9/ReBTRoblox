import { api, orNull } from "@/api"
import { pageSignal } from "@/runtime/page"
import type { UserId } from "@/api/ids"

const perPage = <T>(load: (userId: UserId) => Promise<T | null>) => {
	let page: AbortSignal | null = null
	const kept = new Map<number, Promise<T | null>>()

	return (userId: UserId): Promise<T | null> => {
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

export const canViewInventory = perPage((userId) => orNull(api.inventory.canView({ userId })))

export const avatarOf = perPage((userId) => orNull(api.avatar.ofUser({ userId })))
