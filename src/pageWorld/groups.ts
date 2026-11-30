import type { InjectedTable } from "@/pageWorld/functions"
import { hijackFunction } from "@/pageWorld/hooks"
import { angularHook } from "@/pageWorld/angular"
import type { PageFn } from "@/pageWorld/types"

// Roblox's group page scope and constants, as far as these hooks touch them.
interface GroupScope {
	isAuthenticatedUser?: boolean
	layout?: { btrPayoutsEnabled?: boolean }
	btrCustomTab?: { name: null }
}

interface GroupTabs {
	tabs: Record<string, unknown>
}

export const groupsFunctions = {
	groupsModifyLayout: () => {
		angularHook.hijackModule("group", {
			groupController(
				target: PageFn,
				thisArg: unknown,
				args: unknown[],
				argsMap: Record<string, unknown>,
			) {
				const result = target.apply(thisArg, args)

				try {
					const $scope = argsMap["$scope"] as GroupScope
					const groupDetailsConstants = argsMap["groupDetailsConstants"] as GroupTabs

					groupDetailsConstants.tabs["payouts"] = {
						state: "about",
						btrCustomTab: "payouts",
						translationKey: "Heading.Payouts",
					}

					$scope.btrCustomTab = {
						name: null,
					}

					hijackFunction($scope, "groupDetailsTabs", (target, thisArg, args) => {
						let result = target.apply(thisArg, args)

						const entries = Object.entries(result as Record<string, unknown>)

						if ($scope.isAuthenticatedUser && $scope.layout?.btrPayoutsEnabled) {
							entries.push(["payouts", groupDetailsConstants.tabs["payouts"]])
						}

						result = Object.fromEntries(entries)

						return result
					})
				} catch (ex) {
					console.error(ex)
				}

				return result
			},
			groupTab(target: PageFn, thisArg: unknown, args: unknown[]) {
				const result = target.apply(thisArg, args) as { scope: Record<string, unknown> }

				try {
					result.scope["btrCustomTab"] = "="
				} catch (ex) {
					console.error(ex)
				}

				return result
			},
		})

		angularHook.hijackModule("groupPayouts", {
			groupPayouts(component: unknown) {
				;(component as { bindings: Record<string, string> }).bindings["layout"] = "="
			},
			groupPayoutsController(
				target: PageFn,
				thisArg: unknown,
				args: unknown[],
				argsMap: Record<string, unknown>,
			) {
				const result = target.apply(thisArg, args)

				try {
					const groupPayoutsService = argsMap["groupPayoutsService"] as object
					const controller = thisArg as { layout: { btrPayoutsEnabled?: boolean } }

					hijackFunction(
						groupPayoutsService,
						"getGroupPayoutRecipients",
						(target, thisArg, args) => {
							const result = target.apply(thisArg, args) as Promise<unknown[]>

							try {
								void result.then(
									(recipients) =>
										(controller.layout.btrPayoutsEnabled = recipients.length > 0),
									() => (controller.layout.btrPayoutsEnabled = false),
								)
							} catch (ex) {
								console.error(ex)
							}

							return result
						},
					)
				} catch (ex) {
					console.error(ex)
				}

				return result
			},
		})
	},
} satisfies InjectedTable
