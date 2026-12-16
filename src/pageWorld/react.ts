import { onSet, hijackFunction, util } from "@/pageWorld/hooks"
import { healthKey, healthHit } from "@/pageWorld/health"
import { isList } from "@/platform/pageInput"
import { getUnknown, isFunction, typed } from "@/util/unknown"
import { contentScript } from "@/pageWorld/messaging"
import { logCaught, own, ownerOf } from "@/pageWorld/shape"
import { fields, isElement, type PageFn, type ReactElement, type ReactLike } from "@/pageWorld/types"

/** A parsed piece of a selector such as `div.name > #id`. */
export interface Selector {
	type?: string
	key?: unknown
	hasProps?: string[]
	props?: Record<string, unknown>
	classList?: string[]
	direct?: boolean
	next?: Selector
}

export type QueryFn = (elem: ReactElement) => unknown
export type Query = string | Selector | QueryFn
type Parsed = Selector | QueryFn

/** [the list the element sits in, ...the elements down to it]. */
export type WrapPath = [unknown[], ...ReactElement[]]

/** An element in a render's output, with DOM-like helpers that edit its parent's children. */
export interface Wrapped {
	0: ReactElement
	path: WrapPath
	btrIsWrapped: true
	_flattened?: boolean
	matches(selector: Query): boolean
	parent(): Wrapped | null
	_children(flatten?: boolean): unknown[]
	prepend(elem: unknown): void
	append(elem: unknown): void
	before(...elems: unknown[]): void
	after(...elems: unknown[]): void
	replaceWith(...elems: unknown[]): void
	remove(): void
	find(selector: Query, depth?: number): Wrapped | null
	classList: {
		contains(name: string): boolean
		add(...names: string[]): void
		remove(...names: string[]): void
		toggle(name: string, force?: boolean): void
	}
}

export interface GlobalState<T> {
	listeners: Set<(counter: number) => void>
	value: T
	counter: number
	subscribe(onChange: () => void): () => void
	set(value: T): void
	update(): void
}

/** Calls the next hook for this render (or the render itself) with the given this and args. */
export type ConstructorHandler<P> = (next: PageFn, thisArg: unknown, args: [P, ...unknown[]]) => unknown

interface ConstructorReplace<P = Record<string, unknown>> {
	index: number
	filter: (props: P) => unknown
	handler: ConstructorHandler<P>
	healthKey: string | false
	removed?: boolean
	remove(): void
}

interface StateHijack {
	filter: (value: unknown, index: number) => unknown
	transform?: ((value: unknown, initial: boolean) => unknown) | undefined
	permanent?: boolean
	resolved?: boolean
}

interface RenderTarget {
	state: unknown[][]
	hijackState?: StateHijack[]
	permanent?: boolean
}

interface InjectedContent {
	healthKey: string | false
	selector: Parsed[]
	tokens: string[] | null
	callback: (elem: Wrapped) => void
}

interface ReactInternals {
	__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE?: Record<string, unknown>
	__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: { ReactCurrentDispatcher: Record<string, unknown> }
}

type Transform = NonNullable<StateHijack["transform"]>

/** One proxy per state setter, so Roblox sees the same function every render, as React promises. */
interface SetterProxy {
	proxy: PageFn
	transforms: Transform[]
}

// Component fiber tags in React 18 and 19.
const COMPONENT_TAGS = new Set([0, 1, 2, 11, 14, 15, 16, 17, 28])

const noopSubscribe = () => () => {}

const DEVTOOLS_HOOK = "__REACT_DEVTOOLS_GLOBAL_HOOK__"

// Next.js pages that load no React this long after load have lost every React hook.
const MISSING_REACT_REPORT = 15_000

const isWrapped = (value: unknown): value is Wrapped => !!fields(value)?.["btrIsWrapped"]

const hasProps = (args: unknown[]): args is [Record<string, unknown>, ...unknown[]] => !!fields(args[0])

// className is Roblox's prop: a string, or missing.
const classNamesOf = (elem: ReactElement): string[] => ((elem.props.className ?? "") as string).split(" ")

const wrappedProto: Omit<Wrapped, 0 | "path" | "classList"> & ThisType<Wrapped> = {
	btrIsWrapped: true,

	matches(selector) {
		return reactHook.selectorMatches(this[0], selector)
	},

	parent() {
		const [list, ...elements] = this.path
		elements.pop()
		return elements.length ? reactHook.wrap([list, ...elements]) : null
	},

	_children(flatten = false) {
		const props = this[0].props
		const children = props.children
		let list = Array.isArray(children) ? children : (props.children = children ? [children] : [])

		if (flatten && !this._flattened) {
			this._flattened = true
			list = props.children = list.flat(16)
		}

		return list
	},

	prepend(elem) {
		this._children().unshift(reactHook.insertable(elem))
	},

	append(elem) {
		this._children().push(reactHook.insertable(elem))
	},

	before(...elems) {
		const parent = this.parent()

		const children = parent ? parent._children(true) : this.path[0]
		const index = children.indexOf(this[0])

		if (index !== -1) {
			children.splice(index, 0, ...elems.map((elem) => reactHook.insertable(elem)))
		}
	},

	after(...elems) {
		const parent = this.parent()

		const children = parent ? parent._children(true) : this.path[0]
		const index = children.indexOf(this[0])

		if (index !== -1) {
			children.splice(index + 1, 0, ...elems.map((elem) => reactHook.insertable(elem)))
		}
	},

	replaceWith(...elems) {
		const parent = this.parent()

		const children = parent ? parent._children(true) : this.path[0]
		const index = children.indexOf(this[0])

		if (index !== -1) {
			children.splice(index, 1, ...elems.map((elem) => reactHook.insertable(elem)))
		}

		this.path = [[], this[0]]
	},

	remove() {
		this.replaceWith()
	},

	find(selector, depth = 5) {
		const path = reactHook.queryPath(this[0], selector, depth)
		if (!path) {
			return null
		}

		return reactHook.wrap([...this.path, ...path.slice(1)])
	},
}

Object.defineProperties(wrappedProto, {
	classList: {
		configurable: true,
		get(this: Wrapped) {
			const classList: Wrapped["classList"] = {
				contains: (input) => {
					return classNamesOf(this[0]).includes(input)
				},
				add: (...input) => {
					const classNames = classNamesOf(this[0])

					for (const className of input) {
						if (!classNames.includes(className)) {
							classNames.push(className)
						}
					}

					this[0].props.className = classNames.join(" ")
				},
				remove: (...input) => {
					const classNames = classNamesOf(this[0])

					for (const className of input) {
						const index = classNames.indexOf(className)
						if (index !== -1) {
							classNames.splice(index, 1)
						}
					}

					this[0].props.className = classNames.join(" ")
				},
				toggle: (input, force) => {
					if (force === true || (force !== false && !this.classList.contains(input))) {
						this.classList.add(input)
					} else {
						this.classList.remove(input)
					}
				},
			}

			Object.defineProperty(this, "classList", { value: classList })

			return this.classList
		},
	},
})

export const reactHook = {
	cachedSelectors: typed<Record<string, Selector[]>>({}),
	constructorProxies: new WeakMap<object, boolean>(),
	constructorReplaces: typed<ConstructorReplace[]>([]),
	injectedContent: typed<InjectedContent[]>([]),
	globalHijackState: typed<StateHijack[]>([]),
	renderTarget: typed<RenderTarget | null>(null),
	readyCallbacks: typed<((React: ReactLike) => void)[]>([]),
	React: typed<ReactLike | undefined>(undefined),
	// Next.js pages are server-rendered then hydrated: the first render must match.
	hydrates: false,
	/** Set by markHydrated once React has taken over the whole page. */
	hydrated: false,
	AfterHydration: typed<((props: { children: unknown }) => unknown) | null>(null),
	setterProxies: new WeakMap<object, SetterProxy>(),
	hookedReacts: new WeakSet<object>(),
	hookedDispatchers: new WeakSet<object>(),
	fibersHooked: false,
	commitListeners: new Set<() => void>(),
	sawTurbopack: false,
	turbopackCallbacks: typed<(() => void)[]>([]),
	/** Called with the arguments of each Turbopack module before it runs. What it returns runs after. */
	moduleHook: typed<((args: unknown[]) => () => void) | null>(null),

	/** The page's React, once it has loaded. Throws before. */
	get react(): ReactLike {
		if (!this.React) {
			throw new TypeError("React is not loaded")
		}

		return this.React
	},

	/** Use this, not a second window.React trap, which broke Remove Accessory Limits. */
	whenReady(fn: (React: ReactLike) => void) {
		if (this.React) {
			fn(this.React)
		} else {
			this.readyCallbacks.push(own(fn))
		}
	},

	/** Runs fn once Next.js's module loader Turbopack has loaded, before any module runs. */
	whenTurbopack(fn: () => void) {
		if (this.sawTurbopack) {
			fn()
		} else {
			this.turbopackCallbacks.push(own(fn))
		}
	},

	parseReactStringSelector(selector: string): Selector[] {
		const cached = this.cachedSelectors[selector]
		if (cached) {
			return cached
		}

		util.assert(!/[[+~]/.exec(selector), "complex selectors not supported")
		const result: Selector[] = []

		for (const option of selector.split(/,/)) {
			let nextIsDirect = false
			let previous: Selector | undefined

			for (let piece of option.split(/\s+|(?=>)/)) {
				piece = piece.trim()
				if (!piece.length) {
					continue
				}

				if (piece[0] === ">") {
					util.assert(!nextIsDirect, "duplicate direct child selector")
					nextIsDirect = true

					if (piece.length === 1) {
						continue
					}

					piece = piece.slice(1)
				}

				const attributes = piece.split(/(?=[#.])/)
				const obj: Selector = {}

				if (nextIsDirect) {
					obj.direct = true
				}

				for (const attr of attributes) {
					if (attr[0] === ".") {
						obj.classList = obj.classList ?? []
						obj.classList.push(attr.slice(1))
					} else if (attr[0] === "#") {
						obj.props = obj.props ?? {}
						obj.props["id"] = attr.slice(1)
					} else {
						if (attr !== "*") {
							// A missing type matches any element.
							obj.type = attr.toLowerCase()
						}
					}
				}

				if (previous) {
					previous.next = obj
				} else {
					result.push(obj)
				}

				previous = obj
				nextIsDirect = false
			}
		}

		this.cachedSelectors[selector] = result

		return result
	},

	parseReactSelector(selectors: Query | readonly Query[]): Parsed[] {
		const list = isList(selectors) ? selectors : [selectors]
		const result: Parsed[] = []

		for (const selector of list) {
			if (typeof selector === "string") {
				result.push(...reactHook.parseReactStringSelector(selector))
				continue
			}

			result.push(selector)
		}

		return result
	},

	selectorMatches(elem: unknown, selectors: Query | readonly Query[]) {
		if (!isElement(elem)) {
			return false
		}

		main: for (const selector of this.parseReactSelector(selectors)) {
			if (typeof selector === "function") {
				if (selector(elem)) {
					return true
				}

				continue
			}

			if (
				selector.type &&
				(typeof elem.type !== "string" || selector.type.toLowerCase() !== elem.type.toLowerCase())
			) {
				continue main
			}

			if (selector.key && selector.key !== elem.key) {
				continue main
			}

			if (selector.hasProps) {
				for (const key of selector.hasProps) {
					if (!(key in elem.props)) {
						continue main
					}
				}
			}

			if (selector.props) {
				for (const key of Object.keys(selector.props)) {
					if (selector.props[key] !== elem.props[key]) {
						continue main
					}
				}
			}

			if (selector.classList) {
				const classes =
					typeof elem.props.className === "string" ? elem.props.className.split(/\s+/g) : []

				for (const className of selector.classList) {
					if (!classes.includes(className)) {
						continue main
					}
				}
			}

			return true
		}

		return false
	},

	/** The first element under targets (each included) that a query matches. */
	queryElement(
		targets: unknown,
		queries: Query | readonly Query[],
		depth = 5,
		mustMatchRoot = false,
	): ReactElement | null {
		const targetList: unknown[] = Array.isArray(targets) ? targets : [targets]
		const queryList = isList(queries) ? queries : [queries]

		for (const target of targetList) {
			if (!isElement(target)) {
				continue
			}

			for (const query of queryList) {
				if (typeof query === "function") {
					if (query(target)) {
						return target
					}
				} else {
					if (this.selectorMatches(target, query)) {
						const next = typeof query === "string" ? undefined : query.next

						if (!next) {
							return target
						}

						const result = this.queryElement(
							target.props.children,
							next,
							depth - 1,
							typeof query !== "string" && !!query.direct,
						)

						if (result) {
							return result
						}
					}
				}
			}

			if (depth >= 2 && !mustMatchRoot) {
				const result = this.queryElement(target.props.children, queryList, depth - 1, mustMatchRoot)

				if (result) {
					return result
				}
			}
		}

		return null
	},

	/** all collects every match (as paths when path is given). Otherwise the first match or its path. */
	_queryList(
		list: unknown[],
		selectors: Parsed[],
		depth: number,
		all: unknown[] | false,
		path: ReactElement[] | null,
	): ReactElement | ReactElement[] | undefined {
		for (const child of list) {
			if (Array.isArray(child)) {
				const result = this._queryList(child, selectors, depth, all, path)

				if (result) {
					return result
				}
			} else if (isElement(child)) {
				const newSelectors: Parsed[] = []
				let matches = false

				for (const selector of selectors) {
					if (typeof selector === "function") {
						if (selector(child)) {
							matches = true
							if (!all) {
								break
							}
						}
					} else {
						if (reactHook.selectorMatches(child, selector)) {
							if (selector.next) {
								newSelectors.push(selector.next)
							} else {
								matches = true
								if (!all) {
									break
								}
							}
						}

						if (!selector.direct) {
							newSelectors.push(selector)
						}
					}
				}

				if (matches) {
					if (all) {
						if (path) {
							all.push([...path, child])
						} else {
							all.push(child)
						}
					} else {
						if (path) {
							path.push(child)
							return path
						} else {
							return child
						}
					}
				}

				if (newSelectors.length > 0 && depth > 0) {
					if (path) {
						path.push(child)
					}
					const result = this._queryList([child.props.children], newSelectors, depth - 1, all, path)
					if (path) {
						path.pop()
					}

					if (result) {
						return result
					}
				}
			}
		}

		return undefined
	},

	querySelector(element: unknown, selectors: Query | readonly Query[], depth = 5): ReactElement | null {
		if (!isElement(element)) {
			return null
		}

		const result = this._queryList(
			[element.props.children],
			this.parseReactSelector(selectors),
			depth,
			false,
			null,
		)

		return result && !Array.isArray(result) ? result : null
	},

	/** Like querySelector, but the elements from element down to the match. */
	queryPath(element: unknown, selectors: Query | readonly Query[], depth = 5): ReactElement[] | null {
		if (!isElement(element)) {
			return null
		}

		const result = this._queryList(
			[element.props.children],
			this.parseReactSelector(selectors),
			depth,
			false,
			[element],
		)

		return Array.isArray(result) ? result : null
	},

	queryPathsAll(element: unknown, selectors: Query | readonly Query[], depth = 5): ReactElement[][] | null {
		if (!isElement(element)) {
			return null
		}

		const all: ReactElement[][] = []
		this._queryList([element.props.children], this.parseReactSelector(selectors), depth, all, [element])

		return all
	},

	unwrap(elem: unknown): unknown {
		return isWrapped(elem) ? elem[0] : elem
	},

	/** Not while a page hydrates: a prop changed in a part still hydrating throws it away (418). */
	canChangeProps() {
		return !this.hydrates || this.hydrated
	},

	/** On hydrated pages, renders nothing while hydrating: extras in that render cause 418. */
	insertable(elem: unknown): unknown {
		const element = this.unwrap(elem)

		if (!this.hydrates || element == null || typeof element === "boolean") {
			return element
		}

		this.AfterHydration ??= ({ children }) => {
			const react = this.react

			// The server snapshot is only read while hydrating. Later mounts render at once.
			if (react.useSyncExternalStore) {
				const ready = react.useSyncExternalStore(
					noopSubscribe,
					() => true,
					() => false,
				)
				return ready ? children : null
			}

			const [ready, setReady] = react.useState(false)
			react.useEffect(() => setReady(true), [])
			return ready ? children : null
		}

		return this.react.createElement(
			this.AfterHydration,
			{ key: fields(element)?.["key"] ?? undefined },
			element,
		)
	},

	wrap(path: WrapPath): Wrapped {
		if (!Array.isArray(path)) {
			throw new Error("path is not an array")
		}
		// The prototype supplies every method.
		const wrapped = { [0]: path.at(-1), path: path, __proto__: wrappedProto }
		return wrapped as unknown as Wrapped
	},

	createGlobalState<T>(value: T): GlobalState<T> {
		const listeners = new Set<(counter: number) => void>()

		return {
			listeners,
			value: value,
			counter: 0,

			subscribe(onChange) {
				listeners.add(onChange)
				return () => listeners.delete(onChange)
			},

			set(value) {
				this.value = value
				this.update()
			},

			update() {
				this.counter++

				for (const setValue of listeners.values()) {
					setValue(this.counter)
				}
			},
		}
	},

	/** The counter is the snapshot: update() also follows changes made inside the same value. */
	useGlobalState<T>(globalState: GlobalState<T>): T {
		const react = this.react

		if (react.useSyncExternalStore) {
			react.useSyncExternalStore(globalState.subscribe, () => globalState.counter)
			return globalState.value
		}

		const [, setValue] = react.useState<number>()

		react.useEffect(() => {
			globalState.listeners.add(setValue)
			return () => {
				globalState.listeners.delete(setValue)
			}
		}, [])

		return globalState.value
	},

	/** Props are Roblox's, unchecked: P describes the fields a hook reads. */
	hijackConstructor<P extends object = Record<string, unknown>>(
		filter: (props: P) => unknown,
		handler: ConstructorHandler<P>,
	) {
		const info: ConstructorReplace<P> = {
			index: this.constructorReplaces.length,
			filter,
			handler: own(handler),
			healthKey:
				__DEV__ && healthKey(`constructor ${String(filter).replace(/\s+/g, " ").slice(0, 90)}`),

			remove() {
				this.removed = true
			},
		}

		this.constructorReplaces.push(info as unknown as ConstructorReplace)
		return info
	},

	hijackUseState(filter: StateHijack["filter"], transform: StateHijack["transform"], permanent: boolean) {
		const renderTarget = this.renderTarget

		if (!renderTarget) {
			throw new TypeError("not in a render method")
		}

		if (!renderTarget.hijackState) {
			renderTarget.hijackState = []
		}
		renderTarget.hijackState.push({ filter, transform, permanent })
	},

	hijackUseStateGlobal(filter: StateHijack["filter"], transform: StateHijack["transform"]) {
		this.globalHijackState.push({ filter, transform })
	},

	inject(selector: string, callback: (elem: Wrapped) => void) {
		const parsed = this.parseReactSelector(selector)

		// A required id or class per alternative lets onCreateElement skip most full matches.
		const tokens: string[] = []

		for (const option of parsed) {
			const token =
				typeof option === "function" ? undefined : (option.props?.["id"] ?? option.classList?.[0])

			if (typeof token !== "string") {
				tokens.length = 0
				break
			}

			tokens.push(token)
		}

		this.injectedContent.push({
			healthKey: __DEV__ && healthKey(`inject ${selector}`),
			selector: parsed,
			tokens: tokens.length ? tokens : null,
			callback: own(callback),
		})
	},

	nextConstructorReplace(render: PageFn, index: number, thisArg: unknown, args: unknown[]): unknown {
		for (; index < reactHook.constructorReplaces.length; index++) {
			const info = reactHook.constructorReplaces[index]

			if (!info) {
				break
			}

			if (info.removed) {
				reactHook.constructorReplaces.splice(index--, 1)
				continue
			}

			// React can pass no props. `in` filters would throw, which unmounts the render.
			if (!hasProps(args)) {
				continue
			}

			let matches: unknown = false

			try {
				matches = info.filter(args[0])
			} catch (err) {
				logCaught(err, ownerOf(info.handler), "[btr] constructor filter failed")
				continue
			}

			if (matches) {
				if (__DEV__) {
					healthHit(info.healthKey || undefined)
				}

				const next = index + 1
				const attempt: { rendered?: { result: unknown }; threw?: boolean } = {}

				try {
					return info.handler(
						function (this: unknown, ...args: unknown[]) {
							try {
								attempt.rendered = {
									result: reactHook.nextConstructorReplace(render, next, this, args),
								}
							} catch (err) {
								// Suspense throws to suspend. That and Roblox's own errors go on to React.
								attempt.threw = true
								throw err
							}

							return attempt.rendered.result
						},
						thisArg,
						args,
					)
				} catch (err) {
					if (attempt.threw) {
						throw err
					}

					logCaught(err, ownerOf(info.handler), "[btr] constructor hook failed")

					// Rendering twice would run its hooks twice, so a finished render is kept.
					return attempt.rendered
						? attempt.rendered.result
						: reactHook.nextConstructorReplace(render, next, thisArg, args)
				}
			}
		}

		return render.apply(thisArg, args)
	},

	renderProxyProps: {
		apply(render: PageFn, thisArg: unknown, args: unknown[]) {
			if (reactHook.renderTarget) {
				return reactHook.nextConstructorReplace(render, 0, thisArg, args)
			}

			return render.apply(thisArg, args)
		},
	},

	/** Proxies the render of a fiber or element's type, so hijackConstructor sees it run. */
	applyProxy(result: Record<string, unknown>) {
		const type = result["type"]
		if (!type) {
			return
		}

		let target: Record<string, unknown> | undefined
		let key = ""
		let render: unknown

		if (typeof type === "function") {
			const proto = fields(getUnknown(type, "prototype"))

			if (proto?.["isReactComponent"]) {
				target = proto
				key = "render"
				render = proto["render"]
			} else {
				target = result
				key = "type"
				render = type
			}
		} else {
			const component = fields(type)

			if (typeof component?.["render"] === "function") {
				target = component
				key = "render"
				render = component["render"]
			} else if (typeof component?.["type"] === "function") {
				target = component
				key = "type"
				render = component["type"]
			}
		}

		if (target && isFunction(render) && !this.constructorProxies.get(render)) {
			const proxy = new Proxy(render, this.renderProxyProps)
			this.constructorProxies.set(proxy, true)
			target[key] = proxy
		}
	},

	onCreateElement(target: PageFn, thisArg: unknown, args: unknown[]): unknown {
		const result = target.apply(thisArg, args)

		if (!isElement(result)) {
			return result
		}

		const props = result.props
		const className = typeof props.className === "string" ? props.className : ""
		const id = typeof props.id === "string" ? props.id : ""

		const root: unknown[] = [result]
		let wrapped: Wrapped | undefined

		outer: for (const content of this.injectedContent) {
			if (
				content.tokens &&
				!content.tokens.some((token) => token === id || className.includes(token))
			) {
				continue
			}

			try {
				const matching: Selector[] = []

				for (const selector of content.selector) {
					if (reactHook.selectorMatches(result, selector)) {
						if (typeof selector !== "function" && selector.next) {
							matching.push(selector)
						} else {
							if (!wrapped) {
								wrapped = reactHook.wrap([root, result])
							}

							if (__DEV__) {
								healthHit(content.healthKey || undefined)
							}
							content.callback(wrapped)

							if (!root.includes(result)) {
								break outer
							}
						}
					}
				}

				if (matching.length > 0) {
					for (const path of reactHook.queryPathsAll(result, matching, 5) ?? []) {
						const child = reactHook.wrap([root, ...path])

						if (__DEV__) {
							healthHit(content.healthKey || undefined)
						}
						content.callback(child)

						if (!root.includes(result)) {
							break outer
						}
					}
				}
			} catch (ex) {
				logCaught(ex, ownerOf(content.callback))
			}
		}

		return root.length >= 2 ? root : root[0]
	},

	onUseState(target: PageFn, thisArg: unknown, args: unknown[]): unknown {
		const renderTarget = this.renderTarget

		if (!renderTarget) {
			return target.apply(thisArg, args)
		}

		const stateIndex = renderTarget.state.length
		const matching: StateHijack[] = []

		const run = (list: StateHijack[], canResolve?: boolean) => {
			for (const filter of list) {
				if (!filter.resolved && filter.filter(args[0], stateIndex)) {
					if (canResolve) {
						filter.resolved = true
					}

					if (filter.transform) {
						args[0] = filter.transform(args[0], true)
					}

					matching.push(filter)
				}
			}
		}

		if (renderTarget.hijackState) {
			run(renderTarget.hijackState, !renderTarget.permanent)
		}

		run(this.globalHijackState)

		const result = target.apply(thisArg, args) as [unknown, PageFn]
		const transforms: Transform[] = []

		for (const filter of matching) {
			if (filter.transform) {
				transforms.push(filter.transform)
			}
		}

		// Once proxied, always proxied: only which transforms apply changes between renders.
		const setter =
			this.setterProxies.get(result[1]) ?? (transforms.length ? this.proxySetter(result[1]) : null)

		if (setter) {
			setter.transforms = transforms
			result[1] = setter.proxy
		}

		renderTarget.state.push(result)

		return result
	},

	proxySetter(original: PageFn): SetterProxy {
		const setter: SetterProxy = {
			transforms: [],
			proxy: new Proxy(original, {
				apply(target, thisArg: unknown, args: unknown[]) {
					for (const transform of setter.transforms) {
						args[0] = transform(args[0], false)
					}

					return target.apply(thisArg, args)
				},
			}),
		}

		this.setterProxies.set(original, setter)
		return setter
	},

	onReact(_react: unknown) {
		const react = _react as ReactLike & ReactInternals

		// A second call for the same React would wrap createElement twice.
		if (this.hookedReacts.has(react)) {
			return
		}

		this.hookedReacts.add(react)
		this.React = react

		hijackFunction(react, "createElement", this.onCreateElement.bind(this))
		hijackFunction(react, "useState", this.onUseState.bind(this))

		for (const fn of this.readyCallbacks.splice(0)) {
			try {
				fn(react)
			} catch (ex) {
				logCaught(ex, ownerOf(fn))
			}
		}

		// The hooks dispatcher is ReactCurrentDispatcher.current in React 18 on old pages.
		// React 19 on Next.js keeps it in H.
		const internals19 = react.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE

		if (internals19) {
			this.hookDispatcher(internals19, "H")
		} else {
			this.hookDispatcher(
				react.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher,
				"current",
			)
		}

		this.hookFibers()
	},

	/** Tracks whether React is rendering, which hijackUseState and hijackConstructor need. */
	hookDispatcher(dispatcher: Record<string, unknown>, key: string) {
		if (this.hookedDispatchers.has(dispatcher)) {
			return
		}

		this.hookedDispatchers.add(dispatcher)
		let current = dispatcher[key]

		Object.defineProperty(dispatcher, key, {
			configurable: true,
			enumerable: true,
			get() {
				return current
			},
			set(value: unknown) {
				current = value
				const hooks = fields(current)

				// ReactFiberHooks.js sets ContextOnlyDispatcher when not rendering.
				if (hooks && hooks["useCallback"] !== hooks["useEffect"]) {
					reactHook.renderTarget = {
						state: [],
					}
				} else {
					reactHook.renderTarget = null
				}
			},
		})
	},

	/** Proxies each component fiber's type as React sets it, so hijackConstructor sees every render. */
	hookFibers() {
		if (this.fibersHooked) {
			return
		}

		this.fibersHooked = true

		// On Object.prototype, not FiberNode's, so a second copy of react-dom is caught too.
		Object.defineProperty(Object.prototype, "lanes", {
			configurable: true,
			get() {
				return undefined
			},
			set(this: Record<string, unknown>, value: unknown) {
				Object.defineProperty(this, "lanes", {
					enumerable: true,
					configurable: true,
					writable: true,
					value: value,
				})

				const tag = this["tag"]

				// Host fibers are most of the tree and React reads their type constantly.
				if (typeof tag !== "number" || !COMPONENT_TAGS.has(tag) || !("pendingProps" in this)) {
					return
				}

				const fiber = this
				let type = fiber["type"]

				try {
					reactHook.applyProxy(fiber)
				} catch (ex) {
					console.error(ex)
				}

				Object.defineProperty(fiber, "type", {
					configurable: true,
					get() {
						return type
					},
					set(newType: unknown) {
						type = newType
						try {
							reactHook.applyProxy(fiber)
						} catch (ex) {
							console.error(ex)
						}
					},
				})
			},
		})
	},

	onCommit(fn: () => void): () => void {
		this.commitListeners.add(fn)
		return () => this.commitListeners.delete(fn)
	},

	hookDevtools() {
		let hook = fields(getUnknown(globalThis, DEVTOOLS_HOOK))

		if (!hook) {
			let renderers = 0
			// No unmount or post-commit callbacks: React would call those per fiber.
			hook = {
				supportsFiber: true,
				renderers: new Map(),
				inject: () => ++renderers,
				onCommitFiberRoot: () => {},
				checkDCE: () => {},
			}

			// On Window.prototype: the real DevTools checks window's own property and still installs over it.
			try {
				const proto = Reflect.getPrototypeOf(window)

				if (!proto) {
					return
				}

				Object.defineProperty(proto, DEVTOOLS_HOOK, {
					configurable: true,
					writable: true,
					value: hook,
				})
			} catch {
				return
			}
		}

		const target = hook
		const inject = target["inject"]
		const onCommit = target["onCommitFiberRoot"]

		try {
			target["inject"] = function (this: unknown, internals: unknown) {
				// A fallback for when the React export itself wasn't found.
				try {
					const ref = fields(fields(internals)?.["currentDispatcherRef"])

					if (ref) {
						reactHook.hookDispatcher(ref, "H" in ref ? "H" : "current")
						reactHook.hookFibers()
					}
				} catch (ex) {
					console.error(ex)
				}

				return isFunction(inject) ? inject.call(this, internals) : undefined
			}

			target["onCommitFiberRoot"] = function (this: unknown, ...args: unknown[]) {
				for (const fn of reactHook.commitListeners) {
					try {
						fn()
					} catch (ex) {
						console.error(ex)
					}
				}

				return isFunction(onCommit) ? onCommit.apply(this, args) : undefined
			}
		} catch {}
	},

	createElement(...args: Parameters<ReactLike["createElement"]>) {
		return this.react.createElement(...args)
	},

	onJSX(jsx: object) {
		hijackFunction(jsx, "jsxs", this.onCreateElement.bind(this))
		hijackFunction(jsx, "jsx", this.onCreateElement.bind(this))
	},

	/** Chunks push [script, id, factory, ...]. TURBOPACK is an array until its runtime loads. */
	hookTurbopack() {
		let foundReact = false
		let foundJSX = false
		const wrapped = new WeakSet<object>()

		const check = (value: unknown) => {
			const exports = fields(value)

			if (!exports) {
				return
			}

			if (
				!foundReact &&
				isFunction(exports["createElement"]) &&
				isFunction(exports["useContext"]) &&
				typeof exports["version"] === "string"
			) {
				foundReact = true
				this.hydrates = true
				this.onReact(exports)
			} else if (
				!foundJSX &&
				isFunction(exports["jsx"]) &&
				isFunction(exports["jsxs"]) &&
				"Fragment" in exports
			) {
				foundJSX = true
				this.onJSX(exports)
			}
		}

		const wrapChunk = (chunk: unknown, first = 1) => {
			if (!Array.isArray(chunk) || wrapped.has(chunk)) {
				return
			}

			wrapped.add(chunk)

			for (let i = first; i < chunk.length; i++) {
				const factory: unknown = chunk[i]

				// Newer chunks hold their ids and factories in one array: [script, [id, factory, ...]].
				if (Array.isArray(factory)) {
					wrapChunk(factory, 0)
				} else if (isFunction(factory)) {
					chunk[i] = function (this: unknown, ...args: unknown[]) {
						const after = reactHook.moduleHook?.(args)
						const result = factory.apply(this, args)
						after?.()

						if (!foundReact || !foundJSX) {
							try {
								// (context, module, exports): CommonJS modules like React fill module.exports.
								check(fields(args[1])?.["exports"])
							} catch (ex) {
								console.error(ex)
							}
						}

						return result
					}
				}
			}
		}

		let reporting = false

		const reportIfMissing = () => {
			if (reporting) {
				return
			}

			reporting = true

			const report = () =>
				setTimeout(() => {
					if (!foundReact) {
						contentScript.send(
							"injectError",
							"reactHook",
							"React was not found in Turbopack's chunks",
						)
					}
				}, MISSING_REACT_REPORT)

			if (document.readyState === "complete") {
				report()
			} else {
				addEventListener("load", report, { once: true })
			}
		}

		const wrapPush = (value: unknown) => {
			const target = fields(value)
			const push = target?.["push"]

			if (!target || !isFunction(push) || wrapped.has(target)) {
				return
			}

			wrapped.add(target)
			reportIfMissing()
			this.sawTurbopack = true

			for (const fn of this.turbopackCallbacks.splice(0)) {
				try {
					fn()
				} catch (ex) {
					logCaught(ex, ownerOf(fn))
				}
			}

			if (Array.isArray(value)) {
				value.forEach((chunk) => wrapChunk(chunk))
			}

			target["push"] = function (this: unknown, ...chunks: unknown[]) {
				if (!foundReact || !foundJSX || reactHook.moduleHook) {
					chunks.forEach((chunk) => wrapChunk(chunk))
				}

				return push.apply(this, chunks)
			}
		}

		let current = globalThis.TURBOPACK
		wrapPush(current)

		Object.defineProperty(globalThis, "TURBOPACK", {
			configurable: true,
			enumerable: true,
			get: () => current,
			set: (value: unknown) => {
				current = value
				wrapPush(value)
			},
		})
	},

	init() {
		this.hookDevtools()
		onSet(window, "React", this.onReact.bind(this))
		onSet(window, "ReactJSX", this.onJSX.bind(this))
		this.hookTurbopack()
	},
}
