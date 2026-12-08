import { IS_DEV_MODE } from "@/platform/env"
import { injectScript } from "@/platform/messaging"
import { isKey, isText } from "@/platform/pageInput"
import { onceFn, ready } from "@/util"

interface TemplateEntry {
	body?: HTMLElement
	listeners: Set<{ update(): void }>
	listening: boolean
}

const angularTemplateCache: Record<string, TemplateEntry> = {}

const markupOf = (body: HTMLElement) => body.innerHTML

const VOID_ELEMENTS = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i

/** Roblox's templates close some tags XML style, which HTML would read as left open. */
export const openSelfClosed = (markup: string) =>
	markup.replace(/<([\w:-]+)([^>]*)\/>/g, (tag, name: string, rest: string) =>
		VOID_ELEMENTS.test(name) ? tag : `<${name}${rest}></${name}>`,
	)

// Registered on first use, before the first listenForTemplate can be answered.
const listenForTemplates = onceFn(() => {
	injectScript.listen("initTemplate", (key, markup) => {
		// Only accept templates that were asked for and have a plausible size.
		const cacheEntry = isKey(key) ? angularTemplateCache[key] : undefined

		if (!cacheEntry || !isText(markup, 2_000_000)) {
			return
		}

		const html = openSelfClosed(markup)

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
