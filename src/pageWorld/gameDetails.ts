import type { InjectedTable } from "@/pageWorld/functions"
import { hijackFunction } from "@/pageWorld/hooks"
import { reactHook } from "@/pageWorld/react"
import { fields } from "@/pageWorld/types"
import { isFunction } from "@/util/unknown"

export const gameDetailsFunctions = {
	gamedetailsSetupMenu: () => {
		Roblox?.BootstrapWidgets?.SetupPopover(null, null, "[data-bind='game-context-menu']")
	},
	// Clicking the menu's button from a script doesn't close it.
	gamedetailsCloseMenu: () => {
		window.jQuery?.("[data-bind='game-context-menu']").popover?.("hide")
	},
	gamedetails: () => {
		reactHook.inject(".game-description-container", (elem) => {
			elem.replaceWith(
				reactHook.createElement(
					"div",
					{ style: { display: "contents" } },
					reactHook.createElement(
						"div",
						{ id: "btr-description-wrapper", style: { display: "contents" } },
						elem[0],
					),
				),
			)
		})

		reactHook.inject(".container-list.games-detail", (elem) => {
			elem.replaceWith(
				reactHook.createElement(
					"div",
					{ style: { display: "contents" } },
					reactHook.createElement(
						"div",
						{ id: "btr-recommendations-wrapper", style: { display: "contents" } },
						elem[0],
					),
				),
			)
		})

		// Each link is its own component. The list's first state holds the links to match.
		reactHook.inject(".btn-secondary-lg.border", (elem) => {
			const socials = reactHook.renderTarget?.state[0]?.[0]
			const key = Number(elem[0].key)
			const entry = Array.isArray(socials)
				? fields(
						socials.find((x) => {
							const link = fields(x)
							return link?.["id"] === key && typeof link["url"] === "string"
						}),
					)
				: null

			if (entry) {
				elem[0].props["url"] = entry["url"]
				elem[0].props["href"] = entry["url"]

				hijackFunction(elem[0].props, "onClick", (target, thisArg, args) => {
					const event = fields(args[0])
					const preventDefault = event?.["preventDefault"]

					if (isFunction(preventDefault)) {
						preventDefault.call(event)
					}

					const result = target.apply(thisArg, args)
					return result
				})
			}
		})
	},
	gamedetailsJoinServer: (placeId: number, jobId: string) => {
		Roblox.GameLauncher.joinGameInstance(placeId, jobId)
	},
	gamedetailsPlayGame: (placeId: number) => {
		Roblox.GameLauncher.joinMultiplayerGame(placeId, true)
	},
} satisfies InjectedTable
