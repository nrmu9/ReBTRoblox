import { onSet, hijackFunction, isObjectLike } from "@/pageWorld/hooks"
import { logCaught, own, ownerOf, shapeChanged } from "@/pageWorld/shape"
import { applyUnknown, getUnknown, typed } from "@/util/unknown"
import { contentScript } from "@/pageWorld/messaging"
import { healthKey, healthHit, health } from "@/pageWorld/health"
import type { PageFn } from "@/pageWorld/types"
import { RobuxToCash } from "@/pageWorld/state"

/** Runs instead of a controller, service or directive factory. argsMap has its injected args by name. */
export type AngularHook = (
	target: PageFn,
	thisArg: unknown,
	args: unknown[],
	argsMap: Record<string, unknown>,
) => unknown

/** Constants and components are handed over as their value instead. */
export type AngularValueHook = (value: unknown) => void

export type ModuleHook = AngularHook | AngularValueHook

interface TemplateCache {
	get(key: string): unknown
	put(key: string, html: unknown): unknown
}

interface ModuleListeners {
	entries: Record<string, ModuleHook[]>
	configs: AngularHook[]
}

/** Calls callback(target, thisArg, args, argsMap) in place of holder[key], naming args by injects. */
const hijackInjected = (
	holder: object,
	key: PropertyKey,
	injects: ArrayLike<unknown>,
	callback: AngularHook,
) => {
	if (typeof getUnknown(holder, key) !== "function") {
		return
	}

	hijackFunction(holder, key, (target, thisArg, args) => {
		const argsMap: Record<string, unknown> = {}

		for (const [i, arg] of Object.entries(args)) {
			argsMap[String(injects[Number(i)])] = arg
		}

		return callback(target, thisArg, args, argsMap)
	})
}

export const angularHook = {
	templateListeners: typed<Record<string, boolean>>({}),
	cachedTemplates: typed<Record<string, string>>({}),
	templateCaches: typed<TemplateCache[]>([]),

	moduleListeners: typed<Record<string, ModuleListeners>>({}),
	loadedModules: typed<Record<string, AngularModule>>({}),

	listenersOf(moduleName: string): ModuleListeners {
		return (this.moduleListeners[moduleName] ??= { entries: {}, configs: [] })
	},

	applyEntry(entry: AngularModule["_invokeQueue"][number], callback: ModuleHook) {
		const [, type, data] = entry

		if (type === "constant" || type === "component") {
			try {
				;(callback as AngularValueHook)(data[1])
			} catch (ex) {
				logCaught(ex, ownerOf(callback))
			}
			return
		}

		const hook = callback as AngularHook
		const factory = data[1]

		if (typeof factory === "function") {
			// Annotated by name: fn.$inject = ["$scope", ...]. A factory that injects nothing has none.
			const injects = getUnknown(factory, "$inject")
			hijackInjected(data, 1, Array.isArray(injects) ? injects : [], hook)
		} else {
			hijackInjected(data, data.length - 1, data, hook)
		}
	},

	applyConfig(config: AngularModule["_configBlocks"][number], callback: AngularHook) {
		const injects = config[2][0]

		if (typeof injects[injects.length - 1] !== "function") {
			return
		}

		hijackFunction(injects, injects.length - 1, (target, thisArg, args) => {
			const argsMap: Record<string, unknown> = {}

			for (let i = 0; i < injects.length - 1; i++) {
				argsMap[String(injects[i])] = args[i]
			}

			return callback(target, thisArg, args, argsMap)
		})
	},

	hijackModule(moduleName: string, objects: Record<string, ModuleHook>) {
		if (health) {
			const counted: Record<string, ModuleHook> = {}

			for (const [name, callback] of Object.entries(objects)) {
				const key = healthKey(`angular ${moduleName}.${name}`)

				counted[name] = function (this: unknown, ...args: unknown[]) {
					if (__DEV__) {
						healthHit(key)
					}
					return applyUnknown(callback, this, args)
				}
			}

			objects = counted
		}

		for (const callback of Object.values(objects)) {
			own(callback)
		}

		let module: AngularModule | undefined

		try {
			module = angular.module(moduleName)
		} catch (ex) {}

		if (module) {
			for (const entry of module._invokeQueue) {
				const callback = objects[String(entry[2][0])]
				if (callback) {
					this.applyEntry(entry, callback)
				}
			}
		}

		const { entries } = this.listenersOf(moduleName)

		for (const [name, callback] of Object.entries(objects)) {
			;(entries[name] ??= []).push(callback)
		}
	},

	hijackConfig(moduleName: string, callback: AngularHook) {
		let module: AngularModule | undefined

		try {
			module = angular.module(moduleName)
		} catch (ex) {}

		if (module) {
			for (const config of module._configBlocks) {
				this.applyConfig(config, callback)
			}
		}

		this.listenersOf(moduleName).configs.push(callback)
	},

	initModule(module: AngularModule) {
		if (this.loadedModules[module.name] === module) {
			return
		}
		this.loadedModules[module.name] = module

		if (!Array.isArray(module._invokeQueue) || !Array.isArray(module._configBlocks)) {
			shapeChanged("angularHook", "module queues")
			return
		}

		const ngConfig = module.name === "ng" ? module._configBlocks[0]?.[2][0] : undefined

		if (ngConfig) {
			hijackFunction(ngConfig, 1, (target, thisArg, args) => {
				const provide = args[0]

				if (!isObjectLike(provide)) {
					return target.apply(thisArg, args)
				}

				hijackFunction(provide, "provider", (target, thisArg, args) => {
					const providers = args[0]

					if (providers instanceof Object && "$templateCache" in providers) {
						const registry = providers as {
							$templateCache: new (...args: unknown[]) => { $get: unknown[] }
						}

						registry.$templateCache = new Proxy(registry.$templateCache, {
							construct: (target, args) => {
								const result = new target(...args)

								hijackFunction(result.$get, 1, (target, thisArg, args) => {
									const cache = target.apply(thisArg, args) as TemplateCache
									this.templateCaches.push(cache)

									hijackFunction(cache, "put", (target, thisArg, args) => {
										const key = String(args[0])

										const html = args[1]

										// $http caches its raw response under the key before the template text.
										if (this.templateListeners[key] && typeof html === "string") {
											delete this.templateListeners[key]
											contentScript.send("initTemplate", key, html)
										}

										if (this.cachedTemplates[key]) {
											args[1] = this.cachedTemplates[key]
										}

										return target.apply(thisArg, args)
									})

									return cache
								})

								return result
							},
						})
					}

					return target.apply(thisArg, args)
				})

				return target.apply(thisArg, args)
			})
		}

		const route = <T>(queue: T[], callback: (entry: T) => void) => {
			for (const entry of queue) {
				callback(entry)
			}

			hijackFunction(queue, "unshift", (target, thisArg, args) => {
				for (const entry of args) {
					callback(entry as T)
				}

				return target.apply(thisArg, args)
			})

			hijackFunction(queue, "push", (target, thisArg, args) => {
				for (const entry of args) {
					callback(entry as T)
				}

				return target.apply(thisArg, args)
			})
		}

		route(module._configBlocks, (config) => {
			const listeners = this.moduleListeners[module.name]?.configs
			if (!listeners) {
				return
			}

			for (const callback of listeners) {
				this.applyConfig(config, callback)
			}
		})

		route(module._invokeQueue, (entry) => {
			const name = String(entry[2][0])

			const listeners = this.moduleListeners[module.name]?.entries[name]
			if (!listeners) {
				return
			}

			for (const callback of listeners) {
				this.applyEntry(entry, callback)
			}
		})
	},

	init() {
		contentScript.listen("updateTemplate", (key: string, html: string) => {
			this.cachedTemplates[key] = html

			for (const cache of this.templateCaches) {
				if (cache.get(key)) {
					cache.put(key, html)
				}
			}
		})

		contentScript.listen("listenForTemplate", (key: string) => {
			for (const cache of this.templateCaches) {
				const html = cache.get(key)

				if (html) {
					if (typeof html === "string") {
						contentScript.send("initTemplate", key, html)
					}
					return
				}
			}

			this.templateListeners[key] = true
		})

		onSet(window, "angular", (angular) => {
			onSet(angular, "module", () => {
				let didInitNg = false

				hijackFunction(angular, "module", (target, thisArg, args) => {
					if (!didInitNg) {
						didInitNg = true
						const ng = target.call(angular, "ng") as AngularModule
						// A config block, as $filterProvider only exists once ng's own config has run.
						ng.config([
							"$filterProvider",
							(filters: {
								register(name: string, factory: () => (robux: unknown) => string): void
							}) =>
								filters.register(
									"btrCash",
									() => (robux) =>
										typeof robux === "number" && RobuxToCash.isEnabled()
											? RobuxToCash.convert(robux)
											: "",
								),
						])
						this.initModule(ng)
					}

					const module = target.apply(thisArg, args) as AngularModule
					this.initModule(module)
					return module
				})
			})
		})
	},
}
