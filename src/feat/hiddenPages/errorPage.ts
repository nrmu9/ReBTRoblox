import { watch } from "@/core/watch"
import { html } from "@/core/html"
import { query } from "@/core/query"

// Roblox answers these addresses with its error page, hidden by our stylesheet until it's replaced.

const ERROR_CONTENT = "#content > .request-error-page-content"

export const showErrorPage = () => {
	// The page code runs before there is a body, when the setting is off.
	watch("body", (body) => body.classList.add("btr-hidden-page-none"), { once: true })
	query(".btr-hidden-loading")?.remove()
}

export const showLoading = () => {
	document.$watch("#content", (content: HTMLElement) => {
		if (!content.$find(".btr-hidden-loading")) {
			content.prepend(html`<div class="spinner spinner-default btr-hidden-loading"></div>`)
		}
	})
}

export const hideErrorPage = (page: HTMLElement) => {
	document.$watch(ERROR_CONTENT, (error: HTMLElement) => {
		query(".btr-hidden-loading")?.remove()
		error.replaceWith(page)
	})
}
