import { defineFeature } from "@/core/features/define"
import type { SettingPath } from "@/feat/settings"

// Css does the rest; a class toggle is fully reversible, so these need no reload.
const bodyClass = <const Id extends string>(id: Id, settings: SettingPath, className: string) =>
	defineFeature({
		id,
		settings,
		pages: "www",
		run({ watch, signal }) {
			watch(
				"body",
				(body) => {
					body.classList.add(className)
					signal.addEventListener("abort", () => body.classList.remove(className), { once: true })
				},
				{ once: true },
			)
		},
	})

export const noHamburgerFeature = bodyClass("noHamburger", "navigation.noHamburger", "btr-no-hamburger")
export const hideSponsoredFeature = bodyClass("hideSponsored", "general.hideSponsored", "btr-hide-sponsored")
