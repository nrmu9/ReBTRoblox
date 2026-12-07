// New elements come from each mutation batch's added subtrees; a CSS animation per selector catches
// elements that start matching later (a class or attribute change) once they render.

import { scopeSelector } from "@/dom/query"
import { mustWait, whenHydrated } from "@/dom/hydration"
import { elementKeys, isLocalHas, isNonLocal, isScoped, outermost } from "@/dom/watch/selector"

export type WatchRoot = Element | Document | DocumentFragment

export interface EngineOptions {
	once?: boolean
	root?: WatchRoot
	/** True doesn't wait for React to take over the page: only for changes to classes and styles. */
	early?: boolean
}

interface Registration {
	id: number
	selector: string
	handler: (element: Element) => void
	once: boolean
	early: boolean
	root: WatchRoot
	seen: WeakSet<Element>
	animation: string
	/** Matches can't be found inside added subtrees, so the whole root is swept. */
	sweepRoot: boolean
	/** Inserts and removals anywhere can change the matches. */
	nonLocal: boolean
	/** A :has() of descendants: only the mutated nodes' ancestors and the added subtrees can match. */
	localHas: boolean
	/** Found through the shared query of every plain document-wide selector. */
	combined: boolean
	keys: string[] | null
	rule: CSSStyleRule | null
	disposed: boolean
	/** A root outside the document needs its own observer. */
	own: MutationObserver | null
}

const ANIMATION_PREFIX = "btr-hook-"

const registrations = new Map<number, Registration>()
const byAnimation = new Map<string, Registration>()

/** Registrations by the id, class or tag their element must have; unkeyed ones are under "". */
const byKey = new Map<string, Set<Registration>>()

// Keyframes stay in the sheet and their names are reused, so a short wait adds only one rule.
const freeAnimations: string[] = []
let animationCount = 0

const batchListeners = new Set<() => void>()

// Dev only: dev/health.js reads these to find watchers that stopped matching.
const health: Record<string, number> | null = __DEV__
	? ((globalThis as { __btrHealth?: Record<string, number> }).__btrHealth ??= {})
	: null

let sheet: CSSStyleSheet | null = null
let nextId = 0
let holding = false
let combinedSelector: string | null = null

const contains = (root: WatchRoot, element: Element): boolean =>
	root === document ? element.isConnected : root === element || root.contains(element)

/** The node can hold matches for the root: it is inside it, or it holds the root. */
const touches = (root: WatchRoot, node: Node): boolean =>
	root === document || root.contains(node) || node.contains(root)

const holdUntilHydrated = (): void => {
	if (holding) {
		return
	}

	holding = true

	whenHydrated(() => {
		holding = false
		queueMicrotask(sweepAll)
	})
}

const deliver = (registration: Registration, element: Element): void => {
	if (registration.disposed || registration.seen.has(element)) {
		return
	}

	// The stylesheet is global, so animation events arrive from outside a root-scoped watcher.
	if (!contains(registration.root, element)) {
		return
	}

	// Not marked as seen, so the sweep after hydration finds it again.
	if (!registration.early && mustWait(element)) {
		holdUntilHydrated()
		return
	}

	registration.seen.add(element)

	if (health) {
		const key = `watch ${registration.selector}`
		health[key] = (health[key] ?? 0) + 1
	}

	if (registration.once) {
		dispose(registration)
	}

	try {
		registration.handler(element)
	} catch (err) {
		console.error(`[btr] hook handler failed for "${registration.selector}"`, err)
	}
}

// Indexed, not for...of: Firefox content scripts see DOM lists through Xrays.
const deliverAll = (registration: Registration, found: ArrayLike<Element>): void => {
	for (let index = 0; index < found.length; index++) {
		const element = found[index]

		if (element) {
			deliver(registration, element)
		}

		if (registration.disposed) {
			return
		}
	}
}

const sweep = (registration: Registration): void => {
	let found: NodeListOf<Element>

	try {
		found = registration.root.querySelectorAll(registration.selector)
	} catch (err) {
		console.error(`[btr] invalid selector "${registration.selector}"`, err)
		dispose(registration)
		return
	}

	deliverAll(registration, found)
}

/** Checks an added element and its descendants. */
const scan = (registration: Registration, added: Element): void => {
	const { root, selector } = registration

	// Moved back in with the root inside: what was there may never have been seen.
	if (root !== document && added !== root && added.contains(root)) {
		sweep(registration)
		return
	}

	if (!touches(root, added)) {
		return
	}

	if (added !== root && added.matches(selector)) {
		deliver(registration, added)
	}

	if (!registration.disposed && added.firstElementChild) {
		deliverAll(registration, added.querySelectorAll(selector))
	}
}

const sweepAll = (): void => {
	// Copied on purpose: sweeping a registration can dispose others.
	// oxlint-disable-next-line unicorn/no-useless-spread
	for (const registration of [...registrations.values()]) {
		if (!registration.disposed) {
			sweep(registration)
		}
	}
}

/** The registrations an element could match, in the order they were made. */
const candidatesFor = (element: Element): Registration[] => {
	const found: Registration[] = []
	const add = (key: string) => {
		const set = byKey.get(key)

		if (set) {
			for (const registration of set) {
				found.push(registration)
			}
		}
	}

	add("")
	add(element.localName)

	if (element.id) {
		add("#" + element.id)
	}

	const classes = element.classList

	for (let index = 0; index < classes.length; index++) {
		add("." + classes[index])
	}

	return found.toSorted((a, b) => a.id - b.id)
}

const deliverMatching = (element: Element, accept: (registration: Registration) => boolean): void => {
	let last: Registration | null = null

	for (const registration of candidatesFor(element)) {
		// One registration can sit under several keys.
		if (registration === last || registration.disposed || !accept(registration)) {
			continue
		}

		last = registration

		if (!registration.seen.has(element) && element.matches(registration.selector)) {
			deliver(registration, element)
		}
	}
}

const combined = (): string | null => {
	if (combinedSelector === null) {
		const selectors: string[] = []

		for (const registration of registrations.values()) {
			if (registration.combined && !registration.disposed) {
				selectors.push(registration.selector)
			}
		}

		combinedSelector = selectors.length ? `:is(${selectors.join(",")})` : ""
	}

	return combinedSelector || null
}

/** Finds every plain document-wide registration's new matches with one query per added node. */
const scanCombined = (fresh: readonly Element[]): boolean => {
	const selector = combined()

	if (!selector) {
		return true
	}

	const found: Element[] = []

	try {
		for (const node of fresh) {
			if (node.matches(selector)) {
				found.push(node)
			}

			if (node.firstElementChild) {
				const inside = node.querySelectorAll(selector)

				for (let index = 0; index < inside.length; index++) {
					found.push(inside[index] as Element)
				}
			}
		}
	} catch {
		return false
	}

	for (const element of found) {
		deliverMatching(element, (registration) => registration.combined)
	}

	return true
}

/** Every element a mutation happened directly in, and their ancestors. */
const mutatedAncestors = (records: MutationRecord[]): Element[] => {
	const all = new Set<Element>()

	for (let at = 0; at < records.length; at++) {
		for (let node = records[at]?.target ?? null; node; node = node.parentNode) {
			if (node.nodeType !== Node.ELEMENT_NODE || all.has(node as Element)) {
				break
			}

			all.add(node as Element)
		}
	}

	return [...all]
}

const parentOf = (element: Element): Element | null => element.parentElement

const handleRecords = (
	records: MutationRecord[],
	targets: Iterable<Registration>,
	live: (node: Node) => boolean,
	shared: boolean,
) => {
	const added: Element[] = []

	for (let at = 0; at < records.length; at++) {
		const nodes = records[at]?.addedNodes ?? []

		for (let index = 0; index < nodes.length; index++) {
			const node = nodes[index]

			if (node?.nodeType === Node.ELEMENT_NODE) {
				added.push(node as Element)
			}
		}
	}

	const fresh = outermost(added, parentOf).filter(live)
	const combinedDone = shared && fresh.length > 0 && scanCombined(fresh)
	let ancestors: Element[] | null = null

	// Copied on purpose: a handler can dispose or add registrations.
	// oxlint-disable-next-line unicorn/no-useless-spread
	for (const registration of [...targets]) {
		if (registration.disposed || (registration.combined && combinedDone)) {
			continue
		}

		if (registration.nonLocal) {
			sweep(registration)
			continue
		}

		if (registration.sweepRoot) {
			if (fresh.some((node) => touches(registration.root, node))) {
				sweep(registration)
			}
			continue
		}

		if (registration.localHas) {
			ancestors ??= mutatedAncestors(records)

			for (const element of ancestors) {
				if (!registration.seen.has(element) && touches(registration.root, element)) {
					if (element.matches(registration.selector)) {
						deliver(registration, element)
					}
				}

				if (registration.disposed) {
					break
				}
			}
		}

		for (const node of fresh) {
			scan(registration, node)
			if (registration.disposed) {
				break
			}
		}
	}
}

const onMutations = (records: MutationRecord[]): void => {
	handleRecords(records, registrations.values(), (node) => node.isConnected, true)

	for (const listener of batchListeners) {
		try {
			listener()
		} catch (err) {
			console.error("[btr] DOM change listener failed", err)
		}
	}
}

const onAnimationStart = (event: AnimationEvent): void => {
	if (!event.animationName.startsWith(ANIMATION_PREFIX) || !(event.target instanceof Element)) {
		return
	}

	const target = event.target
	const named = byAnimation.get(event.animationName)

	// An element shows one animation, so others it now matches are found here too.
	try {
		deliverMatching(target, (registration) => registration.rule !== null || registration === named)
	} catch {}
}

const ensureSheet = (): CSSStyleSheet => {
	if (sheet) {
		return sheet
	}

	const style = document.createElement("style")
	style.dataset["btrHook"] = ""
	;(document.head ?? document.documentElement).append(style)

	sheet = style.sheet as CSSStyleSheet

	document.addEventListener("animationstart", onAnimationStart, true)
	new MutationObserver(onMutations).observe(document.documentElement, { childList: true, subtree: true })

	return sheet
}

const indexKeys = (registration: Registration, add: boolean): void => {
	for (const key of registration.keys ?? [""]) {
		let set = byKey.get(key)

		if (add) {
			if (!set) {
				set = new Set()
				byKey.set(key, set)
			}
			set.add(registration)
		} else if (set) {
			set.delete(registration)

			if (!set.size) {
				byKey.delete(key)
			}
		}
	}
}

const dispose = (registration: Registration): void => {
	if (registration.disposed) {
		return
	}

	registration.disposed = true
	registrations.delete(registration.id)
	indexKeys(registration, false)
	registration.own?.disconnect()

	if (registration.combined) {
		combinedSelector = null
	}

	const rule = registration.rule

	if (!sheet || !rule) {
		return
	}

	registration.rule = null
	byAnimation.delete(registration.animation)
	freeAnimations.push(registration.animation)

	for (let index = sheet.cssRules.length - 1; index >= 0; index--) {
		if (sheet.cssRules[index] === rule) {
			sheet.deleteRule(index)
			break
		}
	}
}

const addRule = (target: CSSStyleSheet, registration: Registration): void => {
	try {
		let name = freeAnimations.pop()

		if (!name) {
			name = `${ANIMATION_PREFIX}${animationCount++}`
			target.insertRule(
				`@keyframes ${name}{from{outline-color:rgba(0,0,0,0)}to{outline-color:rgba(0,0,0,0)}}`,
				target.cssRules.length,
			)
		}

		try {
			const index = target.insertRule(
				`${registration.selector}{animation-duration:.0001s;animation-name:${name}}`,
				target.cssRules.length,
			)

			registration.rule = target.cssRules[index] as CSSStyleRule
			registration.animation = name
			byAnimation.set(name, registration)
		} catch (err) {
			freeAnimations.push(name)
			throw err
		}
	} catch (err) {
		console.error(`[btr] could not install rule for "${registration.selector}"`, err)
	}
}

/** Calls handler once for every element matching selector inside root, now and later. */
export const register = (
	selector: string,
	handler: (element: Element) => void,
	options: EngineOptions,
): (() => void) => {
	const scoped = scopeSelector(selector)
	const root = options.root ?? document
	const sweepRoot = isScoped(scoped)
	const localHas = !sweepRoot && isLocalHas(scoped)
	const nonLocal = !localHas && isNonLocal(scoped)

	const registration: Registration = {
		id: nextId++,
		selector: scoped,
		handler,
		once: options.once ?? false,
		early: options.early ?? false,
		root,
		seen: new WeakSet(),
		animation: "",
		sweepRoot,
		nonLocal,
		localHas,
		combined: root === document && !sweepRoot && !nonLocal && !localHas,
		keys: elementKeys(scoped),
		rule: null,
		disposed: false,
		own: null,
	}

	registrations.set(registration.id, registration)
	indexKeys(registration, true)

	if (registration.combined) {
		combinedSelector = null
	}

	if (health) {
		health[`watch ${registration.selector}`] ??= 0
	}

	const target = ensureSheet()

	// A stylesheet cannot express :scope, so those rely on the observer alone.
	if (!sweepRoot) {
		addRule(target, registration)
	}

	if (root !== document && !root.isConnected) {
		const own = new MutationObserver((records) =>
			handleRecords(records, [registration], (node) => root.contains(node), false),
		)
		own.observe(root, { childList: true, subtree: true })
		registration.own = own
	}

	sweep(registration)

	return () => dispose(registration)
}

/** Calls fn after each batch of DOM changes, from the observer the watchers already use. */
export const onBatch = (fn: () => void): (() => void) => {
	ensureSheet()
	batchListeners.add(fn)
	return () => batchListeners.delete(fn)
}
