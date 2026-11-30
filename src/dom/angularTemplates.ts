import { IS_DEV_MODE } from "@/platform/env"
import { injectScript } from "@/platform/messaging"
import { isKey, isText } from "@/platform/pageInput"
import { toArray } from "@/dom/query"
import { onceFn, ready } from "@/util"

interface TemplateEntry {
	body?: HTMLElement
	listeners: Set<{ update(): void }>
	listening: boolean
}

const angularTemplateCache: Record<string, TemplateEntry> = {}

/** Serialized as XML, which Angular reads as HTML; getHTML() isn't in every supported Chrome. */
const markupOf = (body: HTMLElement) => {
	const serializer = new XMLSerializer()
	return toArray(body.childNodes)
		.map((node) => serializer.serializeToString(node))
		.join("")
}

// Registered on first use, before the first listenForTemplate can be answered.
const listenForTemplates = onceFn(() => {
	injectScript.listen("initTemplate", (key, markup) => {
		// Only templates asked for, and of a size a template could be.
		const cacheEntry = isKey(key) ? angularTemplateCache[key] : undefined

		if (!cacheEntry || !isText(markup, 2_000_000)) {
			return
		}

		// self closing tag support
		const html = markup.replace(/<([\w-:]+)([^>]*)\/>/gi, "<$1$2></$1>")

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

			const args: HTMLElement[] = []

			for (const key of keyArray) {
				const cacheEntry = angularTemplateCache[key]

				if (cacheEntry?.body) {
					cacheEntry.listeners.delete(listener)
					args.push(cacheEntry.body)
				}
			}

			try {
				callback(...args)
			} catch (ex) {
				console.error(ex)
			}

			for (const key of keyArray) {
				const body = angularTemplateCache[key]?.body

				if (body) {
					injectScript.send("updateTemplate", key, markupOf(body))
				}
			}
		},
	}

	for (const key of keyArray) {
		const cacheEntry = (angularTemplateCache[key] ??= { listeners: new Set(), listening: false })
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
