declare const url: string
declare const el: HTMLElement
declare const xsrfFetch: (url: string, init?: object) => Promise<Response>
declare const postJson: (url: string, body: unknown) => Promise<Response>
declare const fetchFile: (url: string) => Promise<Response>
declare const method: string

export const writes = () => [
	xsrfFetch(url, { method: "POST" }), // expect: no-raw-write
	xsrfFetch(url, { method }), // expect: no-raw-write
	xsrfFetch(url, { method: "get" }),
	xsrfFetch(url),
	postJson(url, {}), // expect: no-raw-write
	fetchFile(url),
]

export const fetches = () => [
	fetch(url), // expect: no-raw-fetch
	window.fetch(url), // expect: no-raw-fetch
	globalThis.fetch(url, { method: "DELETE" }), // expect: no-raw-fetch no-raw-write
]

export const sinks = () => {
	el.innerHTML = "<b>x</b>" // expect: no-html-sink
	el.outerHTML = "" // expect: no-html-sink
	el.insertAdjacentHTML("beforeend", "<i></i>") // expect: no-html-sink
	document.write("x") // expect: no-html-sink
	el.textContent = "<b>fine</b>"
}

export const spreads = () => {
	const params = new URLSearchParams(location.search)
	const list = [...document.querySelectorAll("a")] // expect: no-dom-spread
	const kids = [...el.children] // expect: no-dom-spread

	for (const key of params.keys()) { // expect: no-dom-spread
		console.log(key)
	}

	for (const node of el.childNodes) {
		console.log(node)
	}

	return [list, kids, Array.from(params.entries()), [...[1, 2]]] // expect: no-dom-spread
}

export const storage = () => [
	chrome.storage.local, // expect: no-raw-storage
	browser.storage.sync.get("x"), // expect: no-raw-storage
	chrome.storage.onChanged,
]

const load = async () => 1

class Loader {
	async run() {
		this.run() // expect: no-floating-promise
		await this.run()
	}
}

export const floating = () => {
	load() // expect: no-floating-promise
	void load()
	fetch(url) // expect: no-floating-promise no-raw-fetch
	Promise.all([load()]) // expect: no-floating-promise
	return [load(), new Loader()]
}
