import { THROW_DEV_WARNING } from "@/platform/env"
import { modifyAngularTemplate } from "@/dom/angularTemplates"
import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { RobuxToCash } from "@/features/robux/robuxToCash"
import { find, findAll } from "@/dom/query"

/** Cash next to the Robux amounts on /transactions, drawn in the page world. */
export const transactionsCashFeature = defineFeature({
	id: "transactionsCash",
	pages: "money",
	page: { name: "money", eager: true },
})

/** The amount an Angular binding shows, converted, for after it. */
const cashAfter = (elem: Element) =>
	` (${RobuxToCash.convertAngular((elem.getAttribute("ng-bind") ?? "").replace(/\|.*$/, ""))})`

const addCash = () => {
	modifyAngularTemplate("configure-group-page", (template) => {
		const robuxLabel = find(template, `.text-robux[ng-bind="$ctrl.groupFunds | number:0"]`)
		if (!robuxLabel) {
			return THROW_DEV_WARNING("Missing robuxLabel")
		}

		const cashText = ` (${RobuxToCash.convertAngular("$ctrl.groupFunds")})`
		robuxLabel.after(html`<span class="btr-robuxToCash">${cashText}</span>`)
	})

	modifyAngularTemplate("revenue-summary", (template) => {
		for (const elem of findAll(template, `.icon-robux-container > span[ng-bind*="$ctrl"]`)) {
			elem.after(html`<span class="btr-robuxToCash">${cashAfter(elem)}</span>`)
		}
	})

	modifyAngularTemplate("transactions", (template) => {
		for (const elem of findAll(template, `.icon-robux-container > span[ng-bind*="transaction"]`)) {
			const cashText = cashAfter(elem)
			elem.after(
				html`<span class="btr-robuxToCash" title="${cashText.replace(/{{/g, "")}">${cashText}</span>`,
			)
		}
	})
}

// Angular reads each template once a document, so they are rewritten once.
let templatesChanged = false

/** Cash next to a community's funds, revenue and transactions on its configure page. */
export const groupAdminCashFeature = defineFeature({
	id: "groupAdminCash",
	settings: "general.robuxToUSDRate",
	pages: "groupadmin",
	live: false,
	run() {
		if (!templatesChanged && RobuxToCash.isEnabled()) {
			templatesChanged = true
			addCash()
		}
	},
})
