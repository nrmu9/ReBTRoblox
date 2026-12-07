import { find, findAll, req } from "@/dom/query"
import { off, on } from "@/dom/events"
import { dateFormat, dateSince } from "@/util/date"
import { html } from "@/dom/html"

const results: { name: string; pass: boolean; detail: string }[] = []
const check = (name: string, pass: boolean, detail = "") => results.push({ name, pass, detail })

const frag = (markup: string): HTMLElement => {
	const box = document.createElement("div")
	box.append(...Array.from(new DOMParser().parseFromString(markup, "text/html").body.childNodes))
	document.body.append(box)
	return box
}

const click = (target: Element) => target.dispatchEvent(new Event("click", { bubbles: true }))

const run = () => {
	const box = frag(
		`<ul class="list"><li class="a">1</li><li class="b">2<span class="deep">x</span></li></ul>`,
	)

	check("find returns first match", find(box, ".a")?.textContent === "1")
	check("findAll returns all", findAll(box, "li").length === 2)
	check("findAll gives an array", Array.isArray(findAll(box, "li")))
	check("find returns null when absent", find(box, ".nope") === null)

	let threw = false
	try {
		req(box, ".nope")
	} catch {
		threw = true
	}
	check("req throws when absent", threw)

	const list = req(box, ".list")
	check("leading > scopes to direct children", findAll(list, ">li").length === 2)
	check("leading > excludes descendants", findAll(list, ">span").length === 0)
	check("comma selectors scope each branch", findAll(list, ">li, >span").length === 2)

	const btn = req(frag(`<button id="btn">go</button>`), "#btn")
	let direct = 0
	const handler = () => direct++
	on(btn, "click", handler)
	click(btn)
	check("on direct handler fires", direct === 1, "hits=" + direct)

	off(btn, "click", handler)
	click(btn)
	check("off removes direct handler", direct === 1, "hits=" + direct)

	const root = req(frag(`<div id="root"><p class="item">a</p></div>`), "#root")
	let delegated = 0
	let seenTarget: Element | null = null
	on(root, "click", ".item", (ev) => {
		delegated++
		seenTarget = ev.currentTarget
	})

	click(req(root, ".item"))
	check("delegated handler fires", delegated === 1, "hits=" + delegated)
	check("currentTarget is the matched node", (seenTarget as Element | null)?.className === "item")

	const added = document.createElement("p")
	added.className = "item"
	root.append(added)
	click(added)
	check("delegation covers later nodes", delegated === 2, "hits=" + delegated)

	const nest = req(
		frag(`<div id="nest" class="lvl"><div class="lvl"><b class="leaf">x</b></div></div>`),
		"#nest",
	)
	let levels = 0
	on(nest, "click", ".lvl", () => levels++)
	click(req(nest, ".leaf"))
	check("walks up through matching ancestors", levels === 2, "levels=" + levels)

	const stopNest = req(
		frag(`<div id="stop" class="lvl"><div class="lvl"><b class="leaf">x</b></div></div>`),
		"#stop",
	)
	let stopCount = 0
	on(stopNest, "click", ".lvl", (ev) => {
		stopCount++
		ev.stopPropagation()
	})
	click(req(stopNest, ".leaf"))
	check("stopPropagation halts the walk", stopCount === 1, "hits=" + stopCount)

	const onceEl = req(frag(`<div id="once"><i class="t">x</i></div>`), "#once")
	let onceHits = 0
	on(onceEl, "click", ".t", () => onceHits++, { once: true })
	click(req(onceEl, ".t"))
	click(req(onceEl, ".t"))
	check("once fires a single time", onceHits === 1, "hits=" + onceHits)

	const offEl = req(frag(`<div id="off"><i class="t">x</i></div>`), "#off")
	let offHits = 0
	const offFn = () => offHits++
	on(offEl, "click", ".t", offFn)
	off(offEl, "click", ".t", offFn)
	click(req(offEl, ".t"))
	check("off removes a delegated handler", offHits === 0, "hits=" + offHits)

	const sigEl = req(frag(`<div id="sig"><i class="t">x</i></div>`), "#sig")
	const stop = new AbortController()
	let sigHits = 0
	on(sigEl, "click", ".t", () => sigHits++, { signal: stop.signal })
	on(sigEl, "click", () => sigHits++, { signal: stop.signal })
	stop.abort()
	click(req(sigEl, ".t"))
	check("a signal removes both forms", sigHits === 0, "hits=" + sigHits)

	const d = new Date(2020, 0, 2, 3, 4, 5)
	check(
		"dateFormat renders tokens",
		dateFormat(d, "YYYY-MM-DD") === "2020-01-02",
		dateFormat(d, "YYYY-MM-DD"),
	)
	check("dateSince reports elapsed", /ago|Just now/.test(dateSince(new Date())), dateSince(new Date()))

	const card = (name: string, url: string) =>
		html`<div class="card"><a href="${url}" title="${name}">Hi ${name}!</a><span>${name}</span></div>`
	const one = card("<b>x</b>", "/a")
	const two = card("y", "javascript:alert(1)")
	check(
		"html fills text without parsing it",
		one.querySelector("span")?.textContent === "<b>x</b>" && !one.querySelector("b"),
	)
	check("html fills text around a value", one.querySelector("a")?.textContent === "Hi <b>x</b>!")
	check(
		"html calls from one place stay apart",
		two.querySelector("span")?.textContent === "y" && one !== two,
	)
	check("html fills attributes", one.querySelector("a")?.getAttribute("title") === "<b>x</b>")
	check("html drops unsafe addresses", two.querySelector("a")?.getAttribute("href") === "#")
	check("html keeps safe addresses", one.querySelector("a")?.getAttribute("href") === "/a")

	report()
}

const report = (extra = "") => {
	const lines = results.map(
		(r) => (r.pass ? "PASS " : "FAIL ") + r.name + (r.detail ? " (" + r.detail + ")" : ""),
	)
	const out = document.createElement("pre")
	out.id = "results"
	out.textContent = lines.join("\n") + extra
	document.body.append(out)
	const failed = results.filter((r) => !r.pass).length
	document.title = extra ? "ERROR" : failed ? failed + " FAIL" : "ALL PASS"
}

try {
	run()
} catch (err) {
	report("\nTHREW: " + String((err as Error)?.stack ?? err))
}
