import type { InjectedTable } from "@/pageWorld/functions"
import { delay } from "@/util/delay"
import { textInputBox, textInputField } from "@/ui/inputClasses"
import { settings } from "@/pageWorld/state"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import {
	cardOptions,
	extendServerCard,
	noteServerVersion,
	placeOptions,
	tagPrivateServerRows,
	useServerVersions,
} from "@/pageWorld/serverCards"
import { joinInfoOf, wantsServerLookups } from "@/features/servers/format"
import type { ServerCardProps } from "@/pageWorld/serverCards"
import { fields, isElement, str } from "@/pageWorld/types"
import type { ServerDetails } from "@/platform/messages"
import { SECOND } from "@/util/time"
import { isRateLimited } from "@/api/http"
import { logCaught, shapeChanged, ShapeError } from "@/pageWorld/shape"

interface Pager {
	currentPage: number
	targetPage: number
	maxPage: number
	loading: boolean
	foundMaxPage?: boolean
	hasMore?: boolean
	updatingMaxPage?: boolean
}

/** A page of games.roblox.com's public servers. */
interface ServerPage {
	data: unknown[]
	nextPageCursor?: unknown
}

const isServerPage = (json: unknown): json is ServerPage => Array.isArray(fields(json)?.["data"])

interface ServerListProps {
	getGameServers?: unknown
	type?: string
	headerTitle?: unknown
	loadMoreGameInstances?: unknown
	refreshGameInstances?: (options?: unknown) => void
	btrPagerEnabled?: boolean
	showLoadMoreButton?: boolean
	gameInstances?: { id?: unknown; ping?: unknown; fps?: unknown }[]
}

interface RefreshProps {
	isLoading: unknown
	refreshGameInstances: (options?: unknown) => void
	loadMoreGameInstances: unknown
}

type Refresh = (options: { btrRefresh: boolean }) => void

export const serversFunctions = {
	pagedServers: () => {
		const largePageSize = 100
		const pageSize = 12

		const btrPager: Pager = {
			currentPage: 1,
			targetPage: 1,
			maxPage: 1,
			loading: false,
		}
		const promises: Record<string, Promise<unknown>> = {}
		const cursors: unknown[] = []
		// Set once Roblox's servers or list look different. The list goes back to Roblox's own paging.
		let pagerBroken = false

		const btrPagerState = reactHook.createGlobalState(btrPager)
		const serverParams = { sortOrder: "Desc", orderBy: "", excludeFullGames: false }

		// Signed out, v2 has no ping and Roblox only offers the two sorts v1 can do.
		const isSignedIn = () => !!document.querySelector(`meta[name="user-data"]`)

		const serversUrl = (placeId: number, cursor: string) => {
			const common = `excludeFullGames=${serverParams.excludeFullGames}&limit=${largePageSize}&cursor=${cursor}`

			if (isSignedIn()) {
				const orderBy =
					serverParams.orderBy ||
					(serverParams.sortOrder === "Asc" ? "OccupancyAsc" : "OccupancyDesc")

				return `https://games.roblox.com/v2/games/${placeId}/servers/Public?orderBy=${encodeURIComponent(orderBy)}&${common}`
			}

			return `https://games.roblox.com/v1/games/${placeId}/servers/Public?sortOrder=${serverParams.sortOrder}&${common}`
		}

		const loadLargePage = async (placeId: number, largePageIndex: number) => {
			if (largePageIndex >= cursors.length + 2) {
				throw new Error("Tried to load page with no cursor")
			}

			const cursor = String(cursors[largePageIndex - 2] ?? "")

			const url = serversUrl(placeId, cursor)
			let promise = promises[url]

			if (!promise) {
				let numRetries = 0

				const tryRetry = async (res: Response) => {
					if (isRateLimited(res.status) && numRetries < 2) {
						numRetries += 1
						await delay(3 * SECOND)
						return fetch(url, { credentials: "include" })
					}

					return res
				}

				promise = promises[url] = fetch(url, { credentials: "include" })
					.then(tryRetry)
					.then((res): Promise<unknown> | null => (res.ok ? res.json() : null))
					.catch(() => null)
					.finally(() => delete promises[url])
			}

			const json = await promise

			if (!json) {
				throw new Error("Failed to load")
			}

			if (!isServerPage(json)) {
				pagerBroken = true
				shapeChanged("pagedServers", "servers page")
				throw new TypeError("Not a page of servers")
			}

			const maxServer = (largePageIndex - 1) * largePageSize + json.data.length
			const maxPage = Math.max(1, Math.floor((maxServer - 1) / pageSize) + 1)

			if (json.nextPageCursor) {
				cursors[largePageIndex - 1] = json.nextPageCursor

				if (maxPage >= btrPager.maxPage) {
					btrPager.maxPage = maxPage
					btrPager.foundMaxPage = false
					btrPager.hasMore = true
					btrPagerState.update()
				}
			} else {
				const isMaxPage = json.data.length > 0 || largePageIndex === 1

				if (isMaxPage || maxPage <= btrPager.maxPage) {
					btrPager.maxPage = maxPage
					btrPager.foundMaxPage = json.data.length > 0 || largePageIndex === 1
					btrPager.hasMore = false
					btrPagerState.update()
				}
			}

			return json
		}

		const updateMaxPage = async (placeId: number, skipPageIndex: number) => {
			const largePageIndex = Math.min(
				Math.floor((btrPager.maxPage * pageSize - 1) / largePageSize) + 1,
				cursors.length + (btrPager.foundMaxPage ? 1 : 0),
			)

			if (largePageIndex === skipPageIndex) {
				return
			}

			const attemptFindMaxPage = async () => {
				for (let i = largePageIndex; i >= 1; i--) {
					await loadLargePage(placeId, i)

					if (btrPager.foundMaxPage || btrPager.hasMore) {
						break
					}
				}
			}

			btrPager.updatingMaxPage = true
			btrPagerState.update()

			await attemptFindMaxPage().finally(() => {
				btrPager.updatingMaxPage = false
				btrPagerState.update()
			})
		}

		const loadServers = async (placeId: number) => {
			const largePages: Record<number, ServerPage> = {}

			outer: while (true) {
				const targetPage = btrPager.targetPage

				const serversFrom = (targetPage - 1) * pageSize + 1
				const serversTo = serversFrom + pageSize - 1

				const largeFrom = Math.min(
					cursors.length + 1,
					Math.floor((serversFrom - 1) / largePageSize) + 1,
				)
				let largeTo = Math.floor((serversTo - 1) / largePageSize) + 1

				for (let largePageIndex = largeFrom; largePageIndex <= largeTo; largePageIndex++) {
					const json = largePages[largePageIndex]

					if (!json) {
						largePages[largePageIndex] = await loadLargePage(placeId, largePageIndex)
						continue outer
					}

					if (!json.nextPageCursor) {
						const maxServer = (largePageIndex - 1) * largePageSize + json.data.length
						const maxPage = Math.max(1, Math.floor((maxServer - 1) / pageSize) + 1)

						if (maxPage < targetPage) {
							btrPager.targetPage = maxPage
							btrPagerState.update()
							continue outer
						}

						largeTo = largePageIndex
						break
					}
				}

				btrPager.currentPage = targetPage
				btrPagerState.update()

				const result: unknown[] = []

				for (let largePageIndex = largeFrom; largePageIndex <= largeTo; largePageIndex++) {
					const json = largePages[largePageIndex]
					const startIndex = (largePageIndex - 1) * largePageSize

					result.push(
						...(json?.data ?? []).slice(
							Math.max(0, serversFrom - 1 - startIndex),
							Math.max(0, serversTo - startIndex),
						),
					)
				}

				if (!btrPager.updatingMaxPage) {
					void updateMaxPage(placeId, largeTo)
				}

				return result
			}
		}

		let getGameInstancesPromise: Promise<unknown> | null = null
		const btrGetPublicGameInstances = (placeId: number, _cursor: string, params: unknown) => {
			const options = fields(params)

			if (!options?.["btrRefresh"]) {
				const sortOrder = options?.["sortOrder"] === "Asc" ? "Asc" : "Desc"
				const orderBy = str(options?.["orderBy"]) ?? ""
				const excludeFullGames = !!options?.["excludeFullGames"]

				if (
					serverParams.sortOrder !== sortOrder ||
					serverParams.orderBy !== orderBy ||
					serverParams.excludeFullGames !== excludeFullGames
				) {
					getGameInstancesPromise = null

					serverParams.sortOrder = sortOrder
					serverParams.orderBy = orderBy
					serverParams.excludeFullGames = excludeFullGames

					// The cursors and page count belong to the old order.
					cursors.length = 0
					btrPager.maxPage = 1
					btrPager.foundMaxPage = false
					btrPager.hasMore = false
					btrPager.targetPage = 1
				}
			}

			if (!getGameInstancesPromise) {
				btrPager.loading = true
				btrPagerState.update()

				const thisPromise = (getGameInstancesPromise = loadServers(placeId)
					.then(
						(servers) => ({
							data: {
								nextPageCursor: btrPager.currentPage < btrPager.maxPage ? "idk" : null,
								data: servers,
							},
						}),
						() => null,
					)
					.finally(() => {
						if (getGameInstancesPromise === thisPromise) {
							btrPager.loading = false
							btrPagerState.update()

							getGameInstancesPromise = null
						}
					}))
			}

			return getGameInstancesPromise
		}

		const btrPagerConstructor = ({ refreshGameInstances }: { refreshGameInstances: Refresh }) => {
			const btrPager = reactHook.useGlobalState(btrPagerState)

			const canPrev = !btrPager.loading && btrPager.currentPage > 1
			const canNext =
				!btrPager.loading &&
				(!btrPager.foundMaxPage || btrPager.currentPage < (btrPager.maxPage ?? 2))

			const inputRef = React.useRef<HTMLInputElement>()

			// In digits: the box around it has the padding.
			const updateInputWidth = () => {
				const input = inputRef.current

				if (input) {
					input.style.width = `${Math.min(6, Math.max(1, input.value.length))}ch`
				}
			}

			React.useEffect(() => {
				if (inputRef.current) {
					inputRef.current.value = String(btrPager.currentPage)
					updateInputWidth()
				}
			}, [btrPager.currentPage])

			const submit = (pressedEnter: boolean) => {
				const input = inputRef.current

				if (!input) {
					return
				}

				const num = parseInt(input.value, 10)

				if (Number.isSafeInteger(num) && (pressedEnter || btrPager.targetPage !== num)) {
					btrPager.targetPage = Math.max(1, num)
					refreshGameInstances({ btrRefresh: true })
				} else {
					input.value = String(btrPager.currentPage)
				}
			}

			return React.createElement(
				"div",
				{ className: "btr-pager-holder btr-server-pager" },
				React.createElement(
					"ul",
					{ className: "btr-pager" },

					React.createElement(
						"li",
						{ className: `btr-pager-first` },
						React.createElement(
							"button",
							{
								className: "btn-generic-first-page-sm",
								disabled: !canPrev,
								onClick() {
									if (!canPrev) {
										return
									}
									btrPager.targetPage = 1
									refreshGameInstances({ btrRefresh: true })
								},
							},
							React.createElement("span", { className: "icon-first-page" }),
						),
					),

					React.createElement(
						"li",
						{ className: `btr-pager-prev` },
						React.createElement(
							"button",
							{
								className: "btn-generic-left-sm",
								disabled: !canPrev,
								onClick() {
									if (!canPrev) {
										return
									}
									btrPager.targetPage = Math.max(1, btrPager.currentPage - 1)
									refreshGameInstances({ btrRefresh: true })
								},
							},
							React.createElement("span", { className: "icon-left" }),
						),
					),

					React.createElement(
						"li",
						{ className: `btr-pager-mid btr-pager-select flex items-center gap-small` },
						React.createElement("span", {}, "Page"),
						React.createElement(
							"div",
							{ className: `${textInputBox("small")} btr-pager-box` },
							React.createElement("input", {
								className: `${textInputField("small")} btr-pager-cur`,
								style: { appearance: "none" },
								type: "text",
								inputMode: "numeric",
								"aria-label": "Page",
								ref: inputRef,

								onChange() {
									updateInputWidth()
								},

								onKeyDown(e: { which: number; target: HTMLElement }) {
									if (e.which === 13) {
										submit(true)
										e.target.blur()
									}
								},

								onBlur() {
									submit(false)
								},
							}),
						),
						React.createElement(
							"span",
							{},
							` of `,

							React.createElement(
								"span",
								{
									className: "btr-pager-total",
								},
								btrPager.foundMaxPage
									? `${btrPager.maxPage}`
									: btrPager.maxPage > 1
										? `${btrPager.maxPage}+`
										: "1",
							),
						),
					),

					React.createElement(
						"li",
						{ className: `btr-pager-next` },
						React.createElement(
							"button",
							{
								className: "btn-generic-right-sm",
								disabled: !canNext,
								onClick() {
									if (!canNext) {
										return
									}
									btrPager.targetPage = btrPager.currentPage + 1
									refreshGameInstances({ btrRefresh: true })
								},
							},
							React.createElement("span", { className: "icon-right" }),
						),
					),

					React.createElement(
						"li",
						{ className: `btr-pager-last` },
						React.createElement(
							"button",
							{
								className: "btn-generic-last-page-sm",
								disabled: !canNext,
								onClick() {
									if (!canNext) {
										return
									}
									btrPager.targetPage = Math.max(
										btrPager.maxPage ?? 1,
										btrPager.currentPage + 50,
									)
									refreshGameInstances({ btrRefresh: true })
								},
							},
							React.createElement("span", { className: "icon-last-page" }),
						),
					),
				),
			)
		}

		const globalServerRegions: Record<string, ServerDetails> = {}
		const onRegionsChanged = new Set<() => void>()

		contentScript.listen("setServerRegion", (jobId, details) => {
			globalServerRegions[jobId] = details
			noteServerVersion(details)

			for (const fn of onRegionsChanged) {
				fn()
			}
		})

		const game = settings.gamedetails ?? {}
		const place = placeOptions(game.showServerRegion)
		const addServerPager = game.addServerPager
		// Server List Modifications, and whether the cards look each server up.
		const extras = cardOptions(game)
		const lookups = wantsServerLookups(game)

		if (
			(extras && (game.pinPrivateServers || game.privateServerGrid)) ||
			game.privateServerTools ||
			game.hidePrivateServers
		) {
			tagPrivateServerRows()
		}

		reactHook.hijackConstructor<ServerListProps>(
			(props) => props.getGameServers,
			(target, thisArg, args) => {
				const props = args[0]

				if (addServerPager && props.type === "public" && !pagerBroken) {
					props.getGameServers = btrGetPublicGameInstances
				}

				return target.apply(thisArg, args)
			},
		)

		// Roblox's refresh throws during a load, and that throw in its effect unmounts the tab.
		reactHook.hijackConstructor<RefreshProps>(
			(props) =>
				typeof props.refreshGameInstances === "function" &&
				typeof props.loadMoreGameInstances === "function" &&
				"isLoading" in props,
			(target, thisArg, args) => {
				const props = args[0]
				const latest = React.useRef(props)
				// Two refreshes in the same moment both still see the list idle.
				const starting = React.useRef(false)
				const waiting = React.useRef(null as { options: unknown } | null)
				latest.current = props

				const refresh = React.useCallback((options?: unknown) => {
					const { isLoading, refreshGameInstances } = latest.current

					if (isLoading || starting.current) {
						waiting.current = { options }
						return
					}

					starting.current = true

					try {
						refreshGameInstances(options)
					} catch {
						// Roblox still thought a load was running. Retried after it ends.
						starting.current = false
						waiting.current = { options }
					}
				}, [])

				// After a render, a refresh just started shows as loading.
				React.useEffect(() => {
					starting.current = false

					if (!latest.current.isLoading && waiting.current) {
						const { options } = waiting.current
						waiting.current = null
						refresh(options)
					}
				})

				args[0] = { ...props, refreshGameInstances: refresh }
				return target.apply(thisArg, args)
			},
		)

		reactHook.hijackConstructor<ServerListProps>(
			(props) => props.loadMoreGameInstances && "headerTitle" in props,
			(target, thisArg, args) => {
				const props = args[0]

				if (addServerPager && props.type === "public" && !pagerBroken) {
					props.btrPagerEnabled = true
					props.showLoadMoreButton = false
				}

				const result = target.apply(thisArg, args)

				try {
					const list = reactHook.queryElement(result, (x) =>
						str(x.props.id)?.includes("running-games"),
					)
					const children = list?.props.children

					if (props.btrPagerEnabled) {
						if (!Array.isArray(children)) {
							// Roblox's own Load More comes back on the next render.
							pagerBroken = true
							throw new ShapeError("pagedServers", "running-games list")
						}

						children.push(
							React.createElement(btrPagerConstructor, {
								refreshGameInstances: props.refreshGameInstances,
							}),
						)
					}

					const ul = reactHook.queryElement(list, (x) => x.type === "ul", 5)
					const servers = ul?.props.children
					const instances = props.gameInstances

					if (servers && Array.isArray(instances)) {
						for (const server of [servers].flat()) {
							if (isElement(server)) {
								const instance = instances.find((x) => x?.id === server.props.id)
								server.props["ping"] = instance?.ping
								server.props["fps"] = instance?.fps
							}
						}
					}
				} catch (ex) {
					logCaught(ex, "pagedServers")
				}

				return result
			},
		)

		reactHook.hijackConstructor<ServerCardProps>(
			// GameInstanceCard
			(props) => props.gameServerStatus,
			(target, thisArg, args) => {
				const props = args[0]
				const placeId = props.placeId
				const jobId = props.id

				const result = target.apply(thisArg, args)

				// Both settings are fixed for the page's life, so these hooks run every render or never.
				let serverDetails: ServerDetails | null = null

				if (lookups) {
					const [details, setDetails] = React.useState<ServerDetails | null | undefined>(null)
					serverDetails = details ?? null

					React.useEffect(() => {
						const regionOf = () => (jobId === undefined ? undefined : globalServerRegions[jobId])
						const known = regionOf()

						setDetails(known)
						if (known?.kind !== "located" && !joinInfoOf(known) && jobId) {
							// The content script drops a missing place id.
							contentScript.send("getServerRegion", placeId as number, jobId)
						}

						const callback = () => setDetails(regionOf())

						onRegionsChanged.add(callback)
						return () => onRegionsChanged.delete(callback)
					}, [placeId, jobId])
				}

				const versions = extras ? useServerVersions() : null

				try {
					const joinBtn = reactHook.queryElement(result, (x) =>
						str(x.props.className)?.includes("game-server-join-btn"),
					)
					if (joinBtn) {
						joinBtn.props["data-btr-instance-id"] = jobId
					}

					extendServerCard(result, props, serverDetails, extras, place, versions)
				} catch (ex) {
					console.error(ex)
				}

				return result
			},
		)

		reactHook.hijackUseStateGlobal(
			(value) =>
				typeof value === "string" && ["tab-about", "tab-game-instances", "tab-store"].includes(value),
			(value) => {
				if (value === "tab-about" && window.location.hash !== "#!/about") {
					return "tab-game-instances"
				}

				return value
			},
		)
	},
} satisfies InjectedTable
