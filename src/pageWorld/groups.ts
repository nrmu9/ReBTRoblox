import type { InjectedTable } from "@/pageWorld/functions"
import { hijackFunction } from "@/pageWorld/hooks"
import { angularHook } from "@/pageWorld/angular"
import { shapeChanged } from "@/pageWorld/shape"
import { fields, type PageFn } from "@/pageWorld/types"
import { isFunction } from "@/util/unknown"

const FEATURE = "groupsModifyLayout"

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
				const $scope = fields(argsMap["$scope"])
				const tabs = fields(fields(argsMap["groupDetailsConstants"])?.["tabs"])

				if (!$scope || !tabs || !isFunction($scope["groupDetailsTabs"])) {
					shapeChanged(FEATURE, "groupController tabs")
					return result
				}

				const payouts = {
					state: "about",
					btrCustomTab: "payouts",
					translationKey: "Heading.Payouts",
				}

				tabs["payouts"] = payouts
				$scope["btrCustomTab"] = { name: null }

				hijackFunction($scope, "groupDetailsTabs", (target, thisArg, args) => {
					const result = target.apply(thisArg, args)
					const shown = fields(result)

					if (!shown) {
						shapeChanged(FEATURE, "groupDetailsTabs")
						return result
					}

					const entries = Object.entries(shown)

					if ($scope["isAuthenticatedUser"] && fields($scope["layout"])?.["btrPayoutsEnabled"]) {
						entries.push(["payouts", payouts])
					}

					return Object.fromEntries(entries)
				})

				return result
			},
			groupTab(target: PageFn, thisArg: unknown, args: unknown[]) {
				const result = target.apply(thisArg, args)
				const scope = fields(fields(result)?.["scope"])

				if (scope) {
					scope["btrCustomTab"] = "="
				} else {
					shapeChanged(FEATURE, "groupTab scope")
				}

				return result
			},
		})

		angularHook.hijackModule("groupPayouts", {
			groupPayouts(component: unknown) {
				const bindings = fields(fields(component)?.["bindings"])

				if (bindings) {
					bindings["layout"] = "="
				} else {
					shapeChanged(FEATURE, "groupPayouts bindings")
				}
			},
			groupPayoutsController(
				target: PageFn,
				thisArg: unknown,
				args: unknown[],
				argsMap: Record<string, unknown>,
			) {
				const result = target.apply(thisArg, args)
				const service = fields(argsMap["groupPayoutsService"])

				if (!service || !isFunction(service["getGroupPayoutRecipients"])) {
					shapeChanged(FEATURE, "groupPayoutsService")
					return result
				}

				// Bindings such as layout are only set once the controller has been made.
				const enable = (on: boolean) => {
					const layout = fields(fields(thisArg)?.["layout"])

					if (layout) {
						layout["btrPayoutsEnabled"] = on
					} else {
						shapeChanged(FEATURE, "groupPayouts layout")
					}
				}

				hijackFunction(service, "getGroupPayoutRecipients", (target, thisArg, args) => {
					const result = target.apply(thisArg, args)
					const then = fields(result)?.["then"]

					if (isFunction(then)) {
						then.call(
							result,
							(recipients: unknown) => {
								if (!Array.isArray(recipients)) {
									shapeChanged(FEATURE, "payout recipients")
								}

								enable(Array.isArray(recipients) && recipients.length > 0)
							},
							() => enable(false),
						)
					} else {
						shapeChanged(FEATURE, "getGroupPayoutRecipients")
					}

					return result
				})

				return result
			},
		})
	},
} satisfies InjectedTable
