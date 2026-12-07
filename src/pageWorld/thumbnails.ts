import type { InjectedTable } from "@/pageWorld/functions"
import { hijackXHR } from "@/pageWorld/hooks"
import { standInBlocked } from "@/util/blockedAvatar"

const BATCH = /^https:\/\/thumbnails\.roblox\.com\/v1\/batch(?:\?|$)/i
const PLAIN = /^https:\/\/thumbnails\.roblox\.com\/v1\/(users\/avatar(?:-headshot|-bust)?)\?/i

const kindsAsked = (body: unknown): Map<string, string> => {
	const kinds = new Map<string, string>()

	try {
		const sent: unknown = typeof body === "string" ? JSON.parse(body) : null

		if (Array.isArray(sent)) {
			for (const item of sent as ({ requestId?: unknown; type?: unknown } | null)[]) {
				if (typeof item?.requestId === "string" && typeof item.type === "string") {
					kinds.set(item.requestId, item.type)
				}
			}
		}
	} catch {}

	return kinds
}

export const thumbnailsFunctions = {
	// Roblox shows a blocked avatar as nothing, and only asks again for pending ones, for about 10 seconds: too soon for ours.
	blockedAvatars: () => {
		hijackXHR((request) => {
			const plain = PLAIN.exec(request.url)?.[1]

			if (!plain && !BATCH.test(request.url)) {
				return
			}

			let kinds = new Map<string, string>()

			if (!plain) {
				request.onRequest.push(() => {
					kinds = kindsAsked(request.body)
				})
			}

			request.onResponse.push((json) => standInBlocked(json, (id) => plain ?? kinds.get(id)))
		})
	},
} satisfies InjectedTable
