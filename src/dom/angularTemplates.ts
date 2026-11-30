import { IS_DEV_MODE } from "@/platform/env"
import { injectScript } from "@/platform/messaging"
import { isKey, isText } from "@/platform/pageInput"
import { onceFn, ready } from "@/util"

const angularTemplateCache: Record<string, any> = {}

/** Serialized as XML, which Angular reads as HTML; getHTML() isn't in every supported Chrome. */
const markupOf = (body: HTMLElement) => {
	const serializer = new XMLSerializer()
	return [...body.childNodes].map((node) => serializer.serializeToString(node)).join("")
}

// Registered on first use, before the first listenForTemplate can be answered.
const listenForTemplates = onceFn(() => {
	injectScript.listen("initTemplate", (key, markup) => {
		// Only templates asked for, and of a size a template could be.
		if (!isKey(key) || !angularTemplateCache[key] || !isText(markup, 2_000_000)) {
			return
		}

		// self closing tag support
		const html = markup.replace(/<([\w-:]+)([^>]*)\/>/gi, "<$1$2></$1>")

		const cacheEntry = angularTemplateCache[key]
		cacheEntry.body = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body

		for (const listener of cacheEntry.listeners.values()) {
			listener.update()
		}
	})
})

export const modifyAngularTemplate = (
	keyArray: string | string[],
	callback: (...templates: HTMLElement[]) => void,
) => {
	if (typeof keyArray === "string") {
		keyArray = [keyArray]
	}

	listenForTemplates()

	const listener = {
		finished: false,

		update() {
			for (const key of keyArray) {
				// Chrome can answer the first key before the rest have an entry at all.
				if (!angularTemplateCache[key]?.body) {
					return
				}
			}

			if (this.finished) {
				return
			}
			this.finished = true

			const args: any[] = []

			for (const key of keyArray) {
				const cacheEntry = angularTemplateCache[key]
				cacheEntry.listeners.delete(listener)
				args.push(cacheEntry.body)
			}

			try {
				callback(...args)
			} catch (ex) {
				console.error(ex)
			}

			for (const key of keyArray) {
				const cacheEntry = angularTemplateCache[key]
				injectScript.send("updateTemplate", key, markupOf(cacheEntry.body))
			}
		},
	}

	for (const key of keyArray) {
		const cacheEntry = (angularTemplateCache[key] = angularTemplateCache[key] || {
			listeners: new Set(),
			listening: false,
		})
		cacheEntry.listeners.add(listener)

		if (!cacheEntry.listening) {
			cacheEntry.listening = true
			injectScript.send("listenForTemplate", key)
		}
	}

	if (IS_DEV_MODE) {
		ready(() =>
			setTimeout(() => {
				if (!listener.finished) {
					console.warn(`Missing templates in modifyTemplate ${JSON.stringify(keyArray)}`)
				}
			}, 5e3),
		)
	}
}
