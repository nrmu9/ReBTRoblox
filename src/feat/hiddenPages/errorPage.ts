import { waitFor, watch } from "@/core/watch"
import { html } from "@/core/html"
import { find } from "@/core/query"

// Roblox answers these addresses with its error page, hidden by our stylesheet until it's replaced.

const ERROR_CONTENT = "#content > .request-error-page-content"

export const showErrorPage = () => {
	// The page code runs before there is a body, when the setting is off.
	watch("body", (body) => body.classList.add("btr-hidden-page-none"), { once: true })
	find(document, ".btr-hidden-loading")?.remove()
}

export const showLoading = () => {
	void waitFor("#content").then((content) => {
		if (content && !find(content, ".btr-hidden-loading")) {
			content.prepend(html`<div class="spinner spinner-default btr-hidden-loading"></div>`)
		}
	})
}

export const hideErrorPage = (page: HTMLElement) => {
	void waitFor(ERROR_CONTENT).then((error) => {
		if (!error) {
			return
		}

		find(document, ".btr-hidden-loading")?.remove()
		error.replaceWith(page)
	})
}
