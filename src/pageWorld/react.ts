import { onSet, hijackFunction, util } from "@/pageWorld/hooks"
import { healthKey, healthHit } from "@/pageWorld/health"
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

// className is Roblox's prop: a string, or missing.
const classNamesOf = (elem: ReactElement): string[] => ((elem.props.className ?? "") as string).split(" ")

const wrappedProto: Omit<Wrapped, 0 | "path" | "classList"> & ThisType<Wrapped> = {
	btrIsWrapped: true,

	matches(selector) {
		return reactHook.selectorMatches(this[0], selector)
	},

	parent() {
		return this.path.length <= 2 ? null : reactHook.wrap(this.path.slice(0, -1) as WrapPath)
	},

	_children(flatten = false) {
		const props = this[0].props
		let children = props.children

		if (!children) {
			children = props.children = []
		} else if (!Array.isArray(children)) {
			children = props.children = [children]
		}

		let list = children as unknown[]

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
	cachedSelectors: {} as Record<string, Selector[]>,
	constructorProxies: new WeakMap<object, boolean>(),
	constructorReplaces: [] as ConstructorReplace[],
	injectedContent: [] as InjectedContent[],
	globalHijackState: [] as StateHijack[],
	renderTarget: null as RenderTarget | null,
	readyCallbacks: [] as ((React: ReactLike) => void)[],
	React: undefined as ReactLike | undefined,
	// Next.js pages are server-rendered then hydrated: the first render must match.
	hydrates: false,
	AfterHydration: null as ((props: { children: unknown }) => unknown) | null,

	/** The page's React, once it has loaded; throws before. */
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
			this.readyCallbacks.push(fn)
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
							// unset obj.type acts as universal selector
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
		const list = Array.isArray(selectors) ? selectors : [selectors]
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

		main: for (const parsed of this.parseReactSelector(selectors)) {
			// A function here has none of these, so it matches anything.
			const selector: Selector = typeof parsed === "function" ? {} : parsed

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
		const queryList: readonly Query[] = Array.isArray(queries) ? queries : [queries]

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

	/** all collects every match (as paths when path is given); otherwise the first match or its path. */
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

	/** Every match's path from element down. */
	queryPathsAll(element: unknown, selectors: Query | readonly Query[], depth = 5): ReactElement[][] | null {
		if (!isElement(element)) {
			return null
		}

		const all: ReactElement[][] = []
		this._queryList([element.props.children], this.parseReactSelector(selectors), depth, all, [element])

		return all
	},

	unwrap(elem: unknown): unknown {
		return (elem as Partial<Wrapped> | null | undefined)?.btrIsWrapped ? (elem as Wrapped)[0] : elem
	},

	/** Not on hydrated pages: a prop changed in a part still hydrating throws it away (418). */
	canChangeProps() {
		return !this.hydrates
	},

	/** On hydrated pages, waits for the first effect: extras in the first render cause 418. */
	insertable(elem: unknown): unknown {
		const element = this.unwrap(elem)

		if (!this.hydrates || element == null || typeof element === "boolean") {
			return element
		}

		this.AfterHydration ??= ({ children }) => {
			const [ready, setReady] = this.react.useState(false)
			this.react.useEffect(() => setReady(true), [])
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
		return {
			listeners: new Set(),
			value: value,
			counter: 0,

			set(value) {
				this.value = value
				this.update()
			},

			update() {
				this.counter++

				for (const setValue of this.listeners.values()) {
					setValue(this.counter)
				}
			},
		}
	},

	useGlobalState<T>(globalState: GlobalState<T>): T {
		const [, setValue] = this.react.useState<number>()

		this.react.useEffect(() => {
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
			handler,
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
			callback: callback,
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

			// React can pass no props; `in` filters would throw, which unmounts the render.
			const props = args[0]
			if (props === null || typeof props !== "object") {
				continue
			}

			let matches: unknown = false

			try {
				matches = info.filter(props as Record<string, unknown>)
			} catch (err) {
				console.error("[btr] constructor filter failed", err)
				continue
			}

			if (matches) {
				if (__DEV__) {
					healthHit(info.healthKey || undefined)
				}

				const next = index + 1

				return info.handler(
					function (this: unknown, ...args: unknown[]) {
						return reactHook.nextConstructorReplace(render, next, this, args)
					},
					thisArg,
					args as [Record<string, unknown>, ...unknown[]],
				)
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
			const proto = fields(type.prototype)

			if (proto?.["isReactComponent"]) {
				target = proto
				key = "render"
				render = proto["render"]
			} else {
				target = result
				key = "type"
				render = type
			}
		} else if (typeof type === "object") {
			const component = type as Record<string, unknown>

			if (typeof component["render"] === "function") {
				target = component
				key = "render"
				render = component["render"]
			} else if (typeof component["type"] === "function") {
				target = component
				key = "type"
				render = component["type"]
			}
		}

		if (target && typeof render === "function" && !this.constructorProxies.get(render)) {
			const proxy = new Proxy(render as PageFn, this.renderProxyProps)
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
				console.error(ex)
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

		for (const filter of matching) {
			const transform = filter.transform

			if (transform) {
				result[1] = new Proxy(result[1], {
					apply(target, thisArg, args: unknown[]) {
						args[0] = transform(args[0], false)
						return target.apply(thisArg, args)
					},
				})
			}
		}

		renderTarget.state.push(result)

		return result
	},

	onReact(_react: unknown) {
		const react = _react as ReactLike & ReactInternals
		this.React = react

		hijackFunction(react, "createElement", this.onCreateElement.bind(this))
		hijackFunction(react, "useState", this.onUseState.bind(this))

		for (const fn of this.readyCallbacks.splice(0)) {
			try {
				fn(react)
			} catch (ex) {
				console.error(ex)
			}
		}

		// Hooks dispatcher: React 18 (old pages) ReactCurrentDispatcher.current, React 19 (Next.js) H.
		const internals19 = react.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE
		const [dispatcher, dispatcherKey] = internals19
			? [internals19, "H"]
			: [react.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher, "current"]
		let current = dispatcher[dispatcherKey]

		Object.defineProperty(Object.prototype, "lanes", {
			configurable: true,
			get() {
				return undefined
			},
			set(this: Record<string, unknown>, value) {
				Object.defineProperty(this, "lanes", {
					enumerable: true,
					configurable: true,
					writable: true,
					value: value,
				})

				if ("tag" in this && "pendingProps" in this) {
					const fiber = this

					if (!fiber["btrAttached"]) {
						fiber["btrAttached"] = true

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
							set(newType) {
								type = newType
								try {
									reactHook.applyProxy(fiber)
								} catch (ex) {
									console.error(ex)
								}
							},
						})
					}
				}
			},
		})

		Object.defineProperty(dispatcher, dispatcherKey, {
			enumerable: true,
			get() {
				return current
			},
			set(value) {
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

	createElement(...args: Parameters<ReactLike["createElement"]>) {
		return this.react.createElement(...args)
	},

	onJSX(jsx: object) {
		hijackFunction(jsx, "jsxs", this.onCreateElement.bind(this))
		hijackFunction(jsx, "jsx", this.onCreateElement.bind(this))
	},

	/** Chunks push [script, id, factory, ...]; TURBOPACK is an array until its runtime loads. */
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
				typeof exports["createElement"] === "function" &&
				typeof exports["useContext"] === "function" &&
				typeof exports["version"] === "string"
			) {
				foundReact = true
				this.hydrates = true
				this.onReact(exports)
			} else if (
				!foundJSX &&
				typeof exports["jsx"] === "function" &&
				typeof exports["jsxs"] === "function" &&
				"Fragment" in exports
			) {
				foundJSX = true
				this.onJSX(exports)
			}
		}

		const wrapChunk = (chunk: unknown) => {
			if (!Array.isArray(chunk) || wrapped.has(chunk)) {
				return
			}

			wrapped.add(chunk)

			for (let i = 1; i < chunk.length; i++) {
				const factory: unknown = chunk[i]

				if (typeof factory === "function") {
					chunk[i] = function (this: unknown, ...args: unknown[]) {
						const result: unknown = factory.apply(this, args)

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

		const wrapPush = (value: unknown) => {
			const target = fields(value)

			if (!target || typeof target["push"] !== "function" || wrapped.has(target)) {
				return
			}

			wrapped.add(target)

			if (Array.isArray(value)) {
				value.forEach(wrapChunk)
			}

			const push = target["push"] as PageFn
			target["push"] = function (this: unknown, ...chunks: unknown[]) {
				if (!foundReact || !foundJSX) {
					chunks.forEach(wrapChunk)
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
		onSet(window, "React", this.onReact.bind(this))
		onSet<object>(window, "ReactJSX", this.onJSX.bind(this))
		this.hookTurbopack()
	},
}
