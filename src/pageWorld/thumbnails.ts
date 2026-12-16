import type { InjectedTable } from "@/pageWorld/functions"
import { hijackXHR } from "@/pageWorld/hooks"
import { kindName, standInAnswers, type Asked } from "@/util/standIn"
import { answerChanged } from "@/pageWorld/shape"
import { fields } from "@/pageWorld/types"

const BATCH = /^https:\/\/thumbnails\.roblox\.com\/v1\/batch(?:\?|$)/i
const PLAIN = /^https:\/\/thumbnails\.roblox\.com\/v1\/([a-z-]+(?:\/[a-z-]+)?)\?/i

const askedInBatch = (body: unknown): Map<string, Asked> => {
	const asked = new Map<string, Asked>()

	try {
		const sent: unknown = typeof body === "string" ? JSON.parse(body) : null
		const items: readonly unknown[] = Array.isArray(sent) ? sent : []

		for (const entry of items) {
			const item = fields(entry)

			if (typeof item?.["requestId"] === "string" && typeof item["type"] === "string") {
				asked.set(item["requestId"], {
					kind: item["type"],
					size: typeof item["size"] === "string" ? item["size"] : "",
					format: typeof item["format"] === "string" ? item["format"] : "Png",
				})
			}
		}
	} catch {}

	return asked
}

const askedInUrl = (url: string, kind: string): Asked => {
	const query = new URL(url).searchParams
	return { kind, size: query.get("size") ?? "", format: query.get("format") ?? "Png" }
}

export const thumbnailsFunctions = {
	// Roblox shows a blocked picture as nothing, and gives up on a pending one after about 10 seconds.
	missingPictures: () => {
		const pendings = new Map<string, number>()

		hijackXHR((request) => {
			const plain = PLAIN.exec(request.url)?.[1]

			// Endpoints without a kind never get a stand-in, and some answer with one object instead of a list.
			if (plain ? kindName(plain) === plain : !BATCH.test(request.url)) {
				return
			}

			let asked = new Map<string, Asked>()

			if (!plain) {
				request.onRequest.push(() => {
					asked = askedInBatch(request.body)
				})
			}

			const fromUrl = plain ? askedInUrl(request.url, plain) : undefined
			request.onResponse.push((json) => {
				if (!Array.isArray(fields(json)?.["data"])) {
					answerChanged(request, "missingPictures", "thumbnail list")
				}

				standInAnswers(json, (id) => fromUrl ?? asked.get(id), pendings)
			})
		})
	},
} satisfies InjectedTable
