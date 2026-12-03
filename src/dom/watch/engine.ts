// New elements come from each mutation batch's added subtrees; a CSS animation per selector catches
// elements that start matching later (a class or attribute change) once they render.

import { scopeSelector } from "@/dom/query"
import { mustWait, whenHydrated } from "@/dom/hydration"
import { isNonLocal, isScoped, outermost } from "@/dom/watch/selector"

export type WatchRoot = Element | Document | DocumentFragment

export interface EngineOptions {
	once?: boolean
	root?: WatchRoot
	/** False skips the elements already there. */
	existing?: boolean
	/** True doesn't wait for React to take over the page: only for changes to classes and styles. */
	early?: boolean
}

interface Registration {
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
	styled: boolean
	disposed: boolean
	/** A root outside the document needs its own observer. */
	own: MutationObserver | null
}

const ANIMATION_PREFIX = "btr-hook-"

const registrations = new Map<string, Registration>()

// Dev only: dev/health.js reads these to find watchers that stopped matching.
const health: Record<string, number> | null = __DEV__
	? ((globalThis as { __btrHealth?: Record<string, number> }).__btrHealth ??= {})
	: null

let sheet: CSSStyleSheet | null = null
let nextId = 0
let holding = false

const contains = (root: WatchRoot, element: Element): boolean =>
	root === document || root === element || root.contains(element)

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

const parentOf = (element: Element): Element | null => element.parentElement

const handleRecords = (
	records: MutationRecord[],
	targets: Iterable<Registration>,
	live: (node: Node) => boolean,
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

	// Copied on purpose: a handler can dispose or add registrations.
	// oxlint-disable-next-line unicorn/no-useless-spread
	for (const registration of [...targets]) {
		if (registration.disposed) {
			continue
		}

		if (registration.nonLocal) {
			sweep(registration)
		} else if (registration.sweepRoot) {
			if (fresh.some((node) => touches(registration.root, node))) {
				sweep(registration)
			}
		} else {
			for (const node of fresh) {
				scan(registration, node)
				if (registration.disposed) {
					break
				}
			}
		}
	}
}

const onMutations = (records: MutationRecord[]): void =>
	handleRecords(records, registrations.values(), (node) => node.isConnected)

const onAnimationStart = (event: AnimationEvent): void => {
	if (!event.animationName.startsWith(ANIMATION_PREFIX)) {
		return
	}

	const registration = registrations.get(event.animationName)

	if (!registration || !(event.target instanceof Element)) {
		return
	}

	// redirectEvents re-dispatches animationstart onto elements that never matched.
	try {
		if (!event.target.matches(registration.selector)) {
			return
		}
	} catch {
		return
	}

	deliver(registration, event.target)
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

const dispose = (registration: Registration): void => {
	if (registration.disposed) {
		return
	}

	registration.disposed = true
	registrations.delete(registration.animation)
	registration.own?.disconnect()

	if (!sheet || !registration.styled) {
		return
	}

	// Exact names: a substring would take btr-hook-10 along with btr-hook-1.
	for (let index = sheet.cssRules.length - 1; index >= 0; index--) {
		const rule = sheet.cssRules[index]
		const name =
			rule instanceof CSSKeyframesRule
				? rule.name
				: rule instanceof CSSStyleRule
					? rule.style.animationName
					: ""

		if (name === registration.animation) {
			sheet.deleteRule(index)
		}
	}
}

const addRules = (target: CSSStyleSheet, registration: Registration): void => {
	try {
		target.insertRule(
			`@keyframes ${registration.animation}{from{outline-color:rgba(0,0,0,0)}to{outline-color:rgba(0,0,0,0)}}`,
			target.cssRules.length,
		)

		target.insertRule(
			`${registration.selector}{animation-duration:.0001s;animation-name:${registration.animation}}`,
			target.cssRules.length,
		)

		registration.styled = true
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

	const registration: Registration = {
		selector: scoped,
		handler,
		once: options.once ?? false,
		early: options.early ?? false,
		root,
		seen: new WeakSet(),
		animation: `${ANIMATION_PREFIX}${nextId++}`,
		sweepRoot: isScoped(scoped),
		nonLocal: isNonLocal(scoped),
		styled: false,
		disposed: false,
		own: null,
	}

	registrations.set(registration.animation, registration)

	if (health) {
		health[`watch ${registration.selector}`] ??= 0
	}

	const target = ensureSheet()

	// A stylesheet cannot express :scope, so those rely on the observer alone.
	if (!registration.sweepRoot) {
		addRules(target, registration)
	}

	if (root !== document && !root.isConnected) {
		const own = new MutationObserver((records) =>
			handleRecords(records, [registration], (node) => root.contains(node)),
		)
		own.observe(root, { childList: true, subtree: true })
		registration.own = own
	}

	if (options.existing ?? true) {
		sweep(registration)
	}

	return () => dispose(registration)
}
