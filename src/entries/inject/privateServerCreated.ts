import type { InjectedTable } from "@/entries/inject/functions"
import { hijackXHR } from "@/entries/inject/hooks"
import { contentScript } from "@/entries/inject/messaging"

const CREATE = /^https:\/\/games\.roblox\.com\/v1\/games\/vip-servers\/\d+(?:\?|$)/i

export const privateServerCreatedFunctions = {
	watchPrivateServerCreation: () => {
		hijackXHR((request: any) => {
			if (String(request.method).toUpperCase() !== "POST" || !CREATE.test(String(request.url))) {
				return
			}

			// A refused purchase still answers, with FailureReason or errors set.
			request.onResponse.push((json: any) => {
				const id = json?.vipServerId

				if (typeof id === "number" && json.FailureReason === undefined && !json.errors) {
					contentScript.send("privateServerCreated", id)
				}
			})
		})
	},
} satisfies InjectedTable
