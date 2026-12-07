import type { InjectedTable } from "@/pageWorld/functions"
import { settings } from "@/pageWorld/state"
import { hijackXHR } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import { fields, isElement, str, type PageFn, type ReactElement } from "@/pageWorld/types"
import { applyRowOrder, parseRowOrder } from "@/features/home/homeOrder"
import { hiddenGame, hiddenItem } from "@/pageWorld/hiding"
import type { HomeRow } from "@/platform/messages"

type Json = Record<string, unknown>

/** A Home sort as omni-recommendation answers it, unchecked past being an object. */
const sortsOf = (json: unknown): Json[] | null => {
	const sorts = fields(json)?.["sorts"]
	return Array.isArray(sorts) ? (sorts as Json[]) : null
}

const homeRow = (sort: Json): HomeRow => {
	const title = sort["topic"]
	const subtitle = sort["subtitle"]

	return {
		id: String(sort["topicId"]),
		...(typeof title === "string" ? { title } : {}),
		...(typeof subtitle === "string" ? { subtitle } : {}),
	}
}

interface FriendProfile {
	userId: number
	names: { username: string }
}

// Whose row Roblox turned out not to show.
const NO_FRIENDS_KEY = "ReBTRoblox:homeNoFriends"

interface FriendsListProps {
	friendsList?: unknown[]
	carouselName?: string
	isAddFriendsTileEnabled?: boolean
}

/** Read per response, so setting changes apply on the next load. */
export const gameFilter = (): ((game: unknown) => boolean) | null => {
	const hideSponsored = !!settings.general?.hideSponsored
	let disliked = new Set<string>()

	if (settings.home?.hideDisliked) {
		try {
			const saved: unknown = JSON.parse(localStorage.getItem("ReBTRoblox:dislikedPlaces") || "[]")
			disliked = new Set((saved as unknown[]).map(String))
		} catch {}
	}

	const hidden = hiddenGame()

	if (!hideSponsored && !disliked.size && !hidden) {
		return null
	}

	return (game) =>
		!(hideSponsored && fields(game)?.["isSponsored"]) &&
		!disliked.has(String(fields(game)?.["rootPlaceId"])) &&
		!hidden?.(game)
}

const CATALOG_TYPES: Record<string, string> = { CatalogAsset: "Asset", CatalogBundle: "Bundle" }

export const homeFunctions = {
	initReactFriends: () => {
		reactHook.hijackConstructor(
			// FriendsCarouselContainer
			(props) => "profileUserId" in props && "carouselName" in props,
			(target, thisArg, args) => {
				const isHome = args[0]["carouselName"] === "WebHomeFriendsCarousel"
				const userId = String(args[0]["profileUserId"])
				// A row that goes away once loaded is better not drawn before.
				const noFriends = isHome && localStorage.getItem(NO_FRIENDS_KEY) === userId

				// disable MustHideConnections so that friends load in faster
				reactHook.hijackUseState(
					(value, index) => value === false && index === 4,
					(value, initial) => (initial && !noFriends ? true : value),
					false,
				)

				const result = target.apply(thisArg, args)

				// Without friends, or with them hidden, Roblox turns the row off again.
				const shown = reactHook.renderTarget?.state?.[4]?.[0]

				if (isHome && shown === noFriends) {
					if (shown) {
						localStorage.removeItem(NO_FRIENDS_KEY)
					} else {
						localStorage.setItem(NO_FRIENDS_KEY, userId)
					}
				}

				return result
			},
		)

		reactHook.hijackConstructor<FriendsListProps>(
			// FriendsList
			(props) => "friendsList" in props,
			(target, thisArg, args) => {
				const props = args[0]
				const friendsList = props.friendsList
				const carouselName = props.carouselName

				let showSecondRow = false

				if (carouselName === "WebHomeFriendsCarousel") {
					showSecondRow = !!settings.home?.friendsSecondRow
				} else if (carouselName === "WebProfileFriendsCarousel") {
					showSecondRow = !!settings.home?.friendsSecondRow

					// Fixes an issue where profile friends list shows one too few friends
					props.isAddFriendsTileEnabled = false
				}

				if (showSecondRow) {
					reactHook.hijackUseState(
						// visibleFriendsList
						(value) => value === friendsList,
						(value, initial) => {
							if (value && friendsList && !initial) {
								const visible = value as unknown[]
								let count = visible.length * 2

								if (carouselName === "WebHomeFriendsCarousel") {
									const isTwoLines = visible.length < friendsList.length
									localStorage.setItem(
										"ReBTRoblox:homeFriendsIsTwoLines",
										isTwoLines ? "true" : "false",
									)

									// account for Add Friends button
									count += 1
								}

								return friendsList.slice(0, count)
							}

							return value
						},
						false,
					)
				}

				// Throws, and so logs, where Roblox's list rendered nothing.
				const result = target.apply(thisArg, args) as ReactElement

				try {
					result.props.className = `${String(result.props.className ?? "")} btr-friends-list`
				} catch (ex) {
					console.error(ex)
				}

				if (showSecondRow) {
					try {
						result.props.className = `${String(result.props.className ?? "")} btr-friends-secondRow`
					} catch (ex) {
						console.error(ex)
					}

					if (carouselName === "WebHomeFriendsCarousel") {
						if (
							!friendsList &&
							localStorage.getItem("ReBTRoblox:homeFriendsIsTwoLines") === "true"
						) {
							try {
								result.props.className = `${String(result.props.className ?? "")} btr-friends-loading-two-lines`
							} catch (ex) {
								console.error(ex)
							}
						}
					}
				}

				return result
			},
		)

		if (settings.home?.friendsShowUsername) {
			const friendsState = reactHook.createGlobalState<Record<number, FriendProfile>>({})

			hijackXHR((request) => {
				if (
					request.method === "POST" &&
					request.url === "https://apis.roblox.com/user-profile-api/v1/user/profiles/get-profiles"
				) {
					request.onRequest.push((request) => {
						const json = JSON.parse(request.body as string) as { fields: string[] }

						if (!json.fields.includes("names.username")) {
							json.fields.push("names.username")
						}

						request.body = JSON.stringify(json)
					})

					request.onResponse.push((json) => {
						const profiles = fields(json)?.["profileDetails"]

						if (!Array.isArray(profiles)) {
							return
						}

						for (const user of profiles as FriendProfile[]) {
							friendsState.value[user.userId] = user
						}

						friendsState.update()
					})
				}
			})

			reactHook.hijackConstructor<{ id: number; displayName?: unknown; userProfileUrl?: unknown }>(
				// FriendTileContent
				(props) => props.displayName && props.userProfileUrl,
				(target, thisArg, args) => {
					const result = target.apply(thisArg, args)

					try {
						const userId = args[0].id

						const labels = reactHook.queryElement(result, (x) =>
							str(x.props.className)?.includes("friends-carousel-tile-labels"),
						)
						const children = labels?.props.children

						if (Array.isArray(children)) {
							const friends = reactHook.useGlobalState(friendsState)
							const friend = friends[userId]

							if (friend) {
								children.splice(
									1,
									0,
									reactHook.createElement("div", {
										className:
											"friends-carousel-tile-sublabel btr-friends-carousel-username-label",
										children: reactHook.createElement("span", {
											className: "btr-friends-carousel-username",
											children: `@${friend.names.username}`,
										}),
									}),
								)
							}
						}
					} catch (ex) {
						console.error(ex)
					}

					return result
				},
			)
		}

		if (settings.home?.friendPresenceLinks) {
			reactHook.hijackConstructor<{ friend?: unknown; gameUrl?: unknown }>(
				// FriendTileDropdown
				(props) => props.friend && props.gameUrl,
				(target, thisArg, args) => {
					const result = target.apply(thisArg, args)

					try {
						const children = (result as ReactElement).props.children as unknown[] | undefined
						const card = children?.[0]

						if (isElement(card) && str(card.props.className)?.includes("in-game-friend-card")) {
							;(children as unknown[])[0] = reactHook.createElement("a", {
								href: args[0].gameUrl,
								style: { display: "contents" },
								onClick: (event: Event) => event.preventDefault(),
								children: card,
							})
						}
					} catch (ex) {
						console.error(ex)
					}

					return result
				},
			)
		}
	},
	filterGames: () => {
		hijackXHR((request) => {
			const charts = /^https:\/\/apis\.roblox\.com\/explore-api\/v1\/get-sort/i.test(request.url)
			const search = /^https:\/\/apis\.roblox\.com\/search-api\/omni-search/i.test(request.url)
			const similar = /^https:\/\/games\.roblox\.com\/v1\/games\/recommendations\//i.test(request.url)

			if (!charts && !search && !similar) {
				return
			}

			request.onResponse.push((json) => {
				const keep = gameFilter()
				const answer = fields(json)

				if (!keep || !answer) {
					return
				}

				if (similar) {
					const games = answer["games"]

					if (Array.isArray(games)) {
						answer["games"] = games.filter(keep)
					}
				} else if (charts) {
					for (const sort of (answer["sorts"] ?? [json]) as unknown[]) {
						const entry = fields(sort)
						const games = entry?.["games"]

						if (entry && Array.isArray(games)) {
							entry["games"] = games.filter(keep)
						}
					}
				} else {
					const results = answer["searchResults"]

					if (Array.isArray(results)) {
						answer["searchResults"] = results.filter((item: unknown) => {
							const result = fields(item)
							const contents = result?.["contents"]

							if (
								!result ||
								result["contentGroupType"] !== "Game" ||
								!Array.isArray(contents)
							) {
								return true
							}

							const kept = contents.filter(keep)
							result["contents"] = kept
							return kept.length > 0
						})
					}
				}
			})
		})
	},
	// Rows are matched by topic id, which unlike the title is not translated.
	homeRows: () => {
		hijackXHR((request) => {
			if (
				request.method !== "POST" ||
				!/^https:\/\/apis\.roblox\.com\/discovery-api\/omni-recommendation$/i.test(request.url)
			) {
				return
			}

			request.onResponse.push((json) => {
				const answer = fields(json)
				let sorts = sortsOf(json)

				if (!answer || !sorts) {
					return
				}

				contentScript.send("homeRows", sorts.map(homeRow))

				let hidden: unknown = []

				try {
					hidden = JSON.parse(settings.home?.hiddenRows || "[]")
				} catch {}

				if (Array.isArray(hidden) && hidden.length) {
					for (let i = sorts.length - 1; i >= 0; i--) {
						if (hidden.includes(String(sorts[i]?.["topicId"]))) {
							sorts.splice(i, 1)
						}
					}
				}

				const order = parseRowOrder(settings.home?.rowOrder)

				if (order.length) {
					sorts = applyRowOrder(sorts, (sort) => String(sort["topicId"]), order)
					answer["sorts"] = sorts
				}

				const keep = gameFilter()
				const hiddenCatalog = hiddenItem()

				if (keep || hiddenCatalog) {
					const metadata = fields(answer["contentMetadata"])
					const games = (fields(metadata?.["Game"]) ?? {}) as Json

					for (const sort of sorts) {
						const list = sort["recommendationList"]

						if (Array.isArray(list)) {
							sort["recommendationList"] = list.filter((item: unknown) => {
								const entry = fields(item)
								const type = String(entry?.["contentType"])
								const id = entry?.["contentId"]

								if (type === "Game") {
									return !keep || keep(games[String(id)] ?? { universeId: id })
								}

								const itemType = CATALOG_TYPES[type]

								return (
									!hiddenCatalog ||
									!itemType ||
									!hiddenCatalog({
										...fields(fields(metadata?.[type])?.[String(id)]),
										id,
										itemType,
									})
								)
							})
						}
					}
				}
			})
		})
	},
	hideFriendActivity: () => {
		hijackXHR((request) => {
			if (
				request.method === "POST" &&
				request.url.match(
					/^https:\/\/apis\.roblox\.com\/discovery-api\/omni-recommendation(-metadata)?$/i,
				)
			) {
				request.onResponse.push((json) => {
					const games = fields(fields(fields(json)?.["contentMetadata"])?.["Game"])

					if (games) {
						for (const gameData of Object.values(games)) {
							delete fields(gameData)?.["friendActivityTitle"]
						}
					}
				})
			}
		})
	},
	favoritesAtTop: () => {
		hijackXHR((request) => {
			if (
				request.method === "POST" &&
				request.url.match(
					/^https:\/\/apis\.roblox\.com\/discovery-api\/omni-recommendation(-metadata)?$/i,
				)
			) {
				request.onResponse.push((json) => {
					const sorts = sortsOf(json)

					// An order set by hand in the settings already says where these go.
					if (
						settings.home?.favoritesAtTop &&
						sorts &&
						!parseRowOrder(settings.home.rowOrder).length
					) {
						const favoritesSort = sorts.find((x) => x["topicId"] === 100000001)
						const continueSort = sorts.find((x) => x["topicId"] === 100000003)

						if (favoritesSort) {
							sorts.splice(sorts.indexOf(favoritesSort), 1)
							sorts.splice(1, 0, favoritesSort)
						}

						if (continueSort) {
							sorts.splice(sorts.indexOf(continueSort), 1)
							sorts.splice(1, 0, continueSort)
						}
					}
				})
			}
		})
	},
	showRecommendationPlayerCount: () => {
		reactHook.hijackConstructor<{ playerCountStyle: string }>(
			(props) => "wideTileType" in props && "gameData" in props && "playerCountStyle" in props,
			(target, thisArg, args) => {
				const props = args[0]
				props.playerCountStyle = "Footer"
				return target.apply(thisArg, args)
			},
		)
	},
	instantGameHoverAction: () => {
		reactHook.inject(".hover-game-tile.old-hover", (elem) => {
			const props = elem[0].props

			const [isFocused, setIsFocused] = reactHook.react.useState(false)

			let className = ((props.className ?? "") as string).replace(/\bfocused\b/, "")
			className += " btr-game-hover-fix"

			if (isFocused) {
				className += " focused"
			}

			props.className = className

			props["onMouseOver"] = new Proxy((props["onMouseOver"] ?? (() => {})) as PageFn, {
				apply(target, thisArg, args: unknown[]) {
					setIsFocused(true)
					return target.apply(thisArg, args)
				},
			})

			props["onMouseLeave"] = new Proxy((props["onMouseLeave"] ?? (() => {})) as PageFn, {
				apply(target, thisArg, args: unknown[]) {
					setIsFocused(false)
					return target.apply(thisArg, args)
				},
			})
		})
	},
} satisfies InjectedTable
