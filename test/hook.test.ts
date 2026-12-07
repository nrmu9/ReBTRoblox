import { observe, waitFor, watch } from "@/dom/watch"

const results: { name: string; pass: boolean; detail: string }[] = []
const check = (name: string, pass: boolean, detail = "") => results.push({ name, pass, detail })
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
// By then animationstart and mutation records have both been delivered.
const settle = async () => {
	await frame()
	await frame()
	await new Promise((r) => setTimeout(r, 0))
}
const until = async (done: () => boolean, timeout = 2000) => {
	const end = performance.now() + timeout
	while (!done() && performance.now() < end) {
		await frame()
	}
	await settle()
}

const add = (cls: string, hidden = false) => {
	const el = document.createElement("div")
	el.className = cls
	if (hidden) {
		el.style.display = "none"
	}
	document.body.append(el)
	return el
}

const report = (extra = "") => {
	const lines = results.map(
		(r) => (r.pass ? "PASS " : "FAIL ") + r.name + (r.detail ? " (" + r.detail + ")" : ""),
	)
	const out = document.createElement("pre")
	out.id = "results"
	out.textContent = lines.join("\n") + extra
	document.body.append(out)
	document.title = extra ? "ERROR" : results.every((r) => r.pass) ? "ALL PASS" : "SOME FAIL"
}

const run = async () => {
	add("t-existing")
	let hits = 0
	watch(".t-existing", () => hits++)
	check("detects pre-existing element", hits === 1, "hits=" + hits)

	let dyn = 0
	watch(".t-dyn", () => dyn++)
	add("t-dyn")
	await until(() => dyn > 0)
	check("detects inserted visible element", dyn === 1, "hits=" + dyn)

	let hidden = 0
	watch(".t-hidden", () => hidden++)
	add("t-hidden", true)
	await until(() => hidden > 0)
	check("detects display:none element via fallback", hidden === 1, "hits=" + hidden)

	let dup = 0
	watch(".t-dup", () => dup++)
	add("t-dup")
	await until(() => dup > 0)
	check("no duplicate delivery", dup === 1, "hits=" + dup)

	let once = 0
	watch(".t-once", () => once++, { once: true })
	add("t-once")
	add("t-once")
	await until(() => once > 0)
	check("once fires exactly once", once === 1, "hits=" + once)

	let after = 0
	const stop = watch(".t-stop", () => after++)
	stop()
	add("t-stop")
	await settle()
	check("dispose stops delivery", after === 0, "hits=" + after)

	const pending = waitFor(".t-wait", { timeout: 2000 })
	setTimeout(() => add("t-wait"), 50)
	check("waitFor resolves", (await pending) !== null)
	check("waitFor times out", (await waitFor(".t-never", { timeout: 100 })) === null)

	const sheetEl = document.querySelector("style[data-btr-hook]") as HTMLStyleElement
	const sheet = sheetEl.sheet as CSSStyleSheet
	const before = sheet.cssRules.length
	const stop2 = watch(".t-rules", () => {})
	const during = sheet.cssRules.length
	stop2()
	const restored = sheet.cssRules.length
	check(
		"css rules added and removed",
		during === before + 2 && restored === before,
		before + "/" + during + "/" + restored,
	)

	await runWatchTests(sheet)
	report()
}

const nest = (outer: string, inner: string) => {
	const el = add(outer)
	el.innerHTML = `<section><p><span class="${inner}"></span></p></section>`
	return el
}

const runWatchTests = async (sheet: CSSStyleSheet) => {
	let nested = 0
	watch(".t-nested", () => nested++)
	nest("t-wrap", "t-nested")
	await until(() => nested > 0)
	check("finds matches deep in an added subtree", nested === 1, "hits=" + nested)

	let later = 0
	const plain = add("t-plain")
	watch(".t-plain.t-later", () => later++)
	plain.classList.add("t-later")
	await until(() => later > 0)
	check("finds an element that starts matching through a class", later === 1, "hits=" + later)

	let shown = 0
	const hidden = add("t-shown", true)
	watch(".t-shown.t-on", () => shown++)
	hidden.classList.add("t-on")
	await settle()
	hidden.style.display = ""
	await until(() => shown > 0)
	check("finds a hidden element that started matching once it shows", shown === 1, "hits=" + shown)

	const box = add("t-box")
	let inside = 0
	watch(".t-in", () => inside++, { root: box })
	add("t-in")
	box.append(Object.assign(document.createElement("div"), { className: "t-in" }))
	await until(() => inside > 0)
	check("a root only sees its own elements", inside === 1, "hits=" + inside)

	let children = 0
	watch(">.t-child", () => children++, { root: box })
	const child = Object.assign(document.createElement("div"), { className: "t-child" })
	child.innerHTML = `<div class="t-child"></div>`
	box.append(child)
	await until(() => children > 0)
	check("a leading > sees later direct children only", children === 1, "hits=" + children)

	let has = 0
	const menu = add("t-menu")
	watch(".t-menu:has(.t-entry)", () => has++)
	menu.append(Object.assign(document.createElement("a"), { className: "t-entry" }))
	await until(() => has > 0)
	check(":has() matches when a descendant arrives", has === 1, "hits=" + has)

	let sibling = 0
	const second = add("t-second")
	watch(".t-first + .t-second", () => sibling++)
	second.before(Object.assign(document.createElement("div"), { className: "t-first" }))
	await until(() => sibling > 0)
	check("+ matches when a sibling arrives", sibling === 1, "hits=" + sibling)

	let moved = 0
	const mover = nest("t-mover", "t-moved")
	watch(".t-moved", () => moved++)
	mover.remove()
	document.body.append(mover)
	await settle()
	check("a moved element isn't delivered again", moved === 1, "hits=" + moved)

	let detached = 0
	const loose = document.createElement("div")
	watch(".t-detached", () => detached++, { root: loose })
	loose.append(Object.assign(document.createElement("div"), { className: "t-detached" }))
	await until(() => detached > 0)
	check("a detached root still sees its inserts", detached === 1, "hits=" + detached)

	const controller = new AbortController()
	let aborted = 0
	const rules = sheet.cssRules.length
	watch(".t-abort", () => aborted++, { signal: controller.signal })
	controller.abort()
	add("t-abort")
	await settle()
	check(
		"abort stops a watch and removes its rules",
		aborted === 0 && sheet.cssRules.length === rules,
		"hits=" + aborted,
	)

	const pending = waitFor<HTMLDivElement>(".t-wait2", { timeout: 2000 })
	setTimeout(() => add("t-wait2"), 30)
	const found = await pending
	check("waitFor gives the element", found?.classList.contains("t-wait2") === true)

	check("waitFor gives null on timeout", (await waitFor(".t-never", { timeout: 30 })) === null)

	const stopWait = new AbortController()
	const waiting = waitFor(".t-never", { signal: stopWait.signal, timeout: Infinity })
	stopWait.abort()
	check("waitFor gives null on abort", (await waiting) === null)

	const observed = add("t-observed")
	const stopObserving = new AbortController()
	let records = 0
	observe(observed, { childList: true }, () => records++, { signal: stopObserving.signal })
	observed.append(document.createElement("i"))
	await until(() => records > 0)
	stopObserving.abort()
	observed.append(document.createElement("i"))
	await settle()
	check("observe stops with the signal", records === 1, "calls=" + records)

	const beforeChain = sheet.cssRules.length
	let chained = 0
	void waitFor(".t-chain-never", { timeout: 30 }).then((element) => element && chained++)
	const duringChain = sheet.cssRules.length
	await new Promise((r) => setTimeout(r, 60))
	add("t-chain-never")
	await settle()
	check(
		"a timed out waitFor drops its rules",
		chained === 0 && duringChain === beforeChain + 2 && sheet.cssRules.length === beforeChain,
		`hits=${chained} rules=${beforeChain}/${duringChain}/${sheet.cssRules.length}`,
	)
}

run().catch((err) => report("\nTHREW: " + String((err && err.stack) || err)))
