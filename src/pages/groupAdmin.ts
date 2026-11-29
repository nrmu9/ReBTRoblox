import { THROW_DEV_WARNING } from "@/core/env"
import { html } from "@/core/html"
import { pageInit } from "@/core/page"
import { RobuxToCash } from "@/feat/robuxToCash"
import { SETTINGS } from "@/feat/settings"
import { initGroupPendingSoon } from "@/feat/spending/pendingSoon"
import { modifyAngularTemplate } from "@/pages/common"

pageInit.groupadmin = () => {
	if (RobuxToCash.isEnabled()) {
		modifyAngularTemplate("configure-group-page", (template) => {
			const robuxLabel = template.$find(`.text-robux[ng-bind="$ctrl.groupFunds | number:0"]`)
			if (!robuxLabel) {
				return THROW_DEV_WARNING("Missing robuxLabel")
			}

			const cashText = ` (${RobuxToCash.convertAngular("$ctrl.groupFunds")})`
			robuxLabel.after(html`<span class="btr-robuxToCash">${cashText}</span>`)
		})

		modifyAngularTemplate("revenue-summary", (template) => {
			for (const elem of template.$findAll(`.icon-robux-container > span[ng-bind*="$ctrl"]`)) {
				const cashText = ` (${RobuxToCash.convertAngular((elem.getAttribute("ng-bind") ?? "").replace(/\|.*$/, ""))})`
				elem.after(html`<span class="btr-robuxToCash">${cashText}</span>`)
			}
		})

		modifyAngularTemplate("transactions", (template) => {
			for (const elem of template.$findAll(`.icon-robux-container > span[ng-bind*="transaction"]`)) {
				const cashText = ` (${RobuxToCash.convertAngular((elem.getAttribute("ng-bind") ?? "").replace(/\|.*$/, ""))})`
				elem.after(
					html`<span class="btr-robuxToCash" title="${cashText.replace(/{{/g, "")}"
						>${cashText}</span
					>`,
				)
			}
		})
	}

	const groupId = Number(new URLSearchParams(location.search).get("id"))

	if (SETTINGS.get("transactions.pendingSoon") && Number.isSafeInteger(groupId) && groupId > 0) {
		initGroupPendingSoon(groupId, new AbortController().signal)
	}
}
