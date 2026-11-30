import type { InjectedTable } from "@/pageWorld/functions"
import { hijackXHR } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { fields } from "@/pageWorld/types"

const CREATE = /^https:\/\/games\.roblox\.com\/v1\/games\/vip-servers\/\d+(?:\?|$)/i

export const privateServerCreatedFunctions = {
	watchPrivateServerCreation: () => {
		hijackXHR((request) => {
			if (String(request.method).toUpperCase() !== "POST" || !CREATE.test(String(request.url))) {
				return
			}

			// A refused purchase still answers, with FailureReason or errors set.
			request.onResponse.push((json) => {
				const answer = fields(json)
				const id = answer?.["vipServerId"]

				if (
					typeof id === "number" &&
					answer?.["FailureReason"] === undefined &&
					!answer?.["errors"]
				) {
					contentScript.send("privateServerCreated", id)
				}
			})
		})
	},
} satisfies InjectedTable
