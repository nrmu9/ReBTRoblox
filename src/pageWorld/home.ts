import type { InjectedTable } from "@/pageWorld/functions"
import { settings } from "@/pageWorld/state"
import { hijackXHR } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import { fields, isElement, str } from "@/pageWorld/types"
import { answerChanged, shapeChanged } from "@/pageWorld/shape"
import { isFunction } from "@/util/unknown"
import { applyRowOrder } from "@/features/home/homeOrder"
import { parseStringList } from "@/platform/settings/json"
import { hiddenGame, hiddenItem } from "@/pageWorld/hiding"
import type { HomeRow } from "@/platform/messages"
import { isId, isRecord } from "@/platform/pageInput"
import { pageValue, setPageValue } from "@/pageWorld/localValues"
import { HomeTopic } from "@/api/enums"

type Json = Record<string, unknown>

/** omni-recommendation's sorts, each unchecked past being an object. */
const sortsOf = (json: unknown): Json[] | null => {
	const sorts = fields(json)?.["sorts"]
	return Array.isArray(sorts) && sorts.every(isRecord) ? sorts : null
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

const isFriendProfile = (value: unknown): value is FriendProfile =>
	typeof fields(value)?.["userId"] === "number" &&
	typeof fields(fields(value)?.["names"])?.["username"] === "string"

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
		disliked = new Set(pageValue("dislikedPlaces"))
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

const MUST_HIDE_FRIENDS =
	/^https:\/\/apis\.roblox\.com\/access-management\/v1\/upsell-feature-access\?(?:.*&)?featureName=MustHideConnections(?:&|$)/i

export const homeFunctions = {
	initReactFriends: () => {
		// Roblox hides some lists that its servers still send. A list hidden by its owner isn't sent at all.
		hijackXHR((request) => {
			if (!MUST_HIDE_FRIENDS.test(request.url)) {
				return
			}

			request.onResponse.push((json) => {
				const answer = fields(json)

				if (typeof answer?.["access"] !== "string") {
					answerChanged(request, "initReactFriends", "MustHideConnections access")
				} else if (answer["access"] === "Granted") {
					answer["access"] = "Denied"
				}
			})
		})

		reactHook.hijackConstructor(
			// FriendsCarouselContainer
			(props) => "profileUserId" in props && "carouselName" in props,
			(target, thisArg, args) => {
				const isHome = args[0]["carouselName"] === "WebHomeFriendsCarousel"
				const userId = Number(args[0]["profileUserId"])
				// A row that goes away once loaded is better not drawn before.
				const noFriends = isHome && pageValue("homeNoFriends") === userId

				// MustHideConnections off, so friends load faster.
				reactHook.hijackUseState(
					(value, index) => value === false && index === 4,
					(value, initial) => (initial && !noFriends ? true : value),
					false,
				)

				const result = target.apply(thisArg, args)

				// Without friends, or with them hidden, Roblox turns the row off again.
				const shown = reactHook.renderTarget?.state?.[4]?.[0]

				if (isHome && shown === noFriends) {
					setPageValue("homeNoFriends", shown || !isId(userId) ? null : userId)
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

					// The Add Friends tile left the profile row one friend short.
					props.isAddFriendsTileEnabled = false
				}

				if (showSecondRow) {
					reactHook.hijackUseState(
						// visibleFriendsList
						(value) => value === friendsList,
						(value, initial) => {
							if (Array.isArray(value) && Array.isArray(friendsList) && !initial) {
								let count = value.length * 2

								if (carouselName === "WebHomeFriendsCarousel") {
									setPageValue("homeFriendsIsTwoLines", value.length < friendsList.length)

									// The Add Friends tile takes a slot.
									count += 1
								}

								return friendsList.slice(0, count)
							}

							return value
						},
						false,
					)
				}

				const result = target.apply(thisArg, args)

				// Roblox's list renders nothing without friends.
				if (!isElement(result)) {
					return result
				}

				result.props.className = `${String(result.props.className ?? "")} btr-friends-list`

				if (showSecondRow) {
					result.props.className = `${String(result.props.className ?? "")} btr-friends-secondRow`

					if (carouselName === "WebHomeFriendsCarousel") {
						if (!friendsList && pageValue("homeFriendsIsTwoLines") === true) {
							result.props.className = `${String(result.props.className ?? "")} btr-friends-loading-two-lines`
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
						const json = fields(JSON.parse(String(request.body)))
						const asked = json?.["fields"]

						if (!json || !Array.isArray(asked)) {
							return
						}

						if (!asked.includes("names.username")) {
							asked.push("names.username")
						}

						request.body = JSON.stringify(json)
					})

					request.onResponse.push((json) => {
						const profiles = fields(json)?.["profileDetails"]
						if (!Array.isArray(profiles)) {
							answerChanged(request, "initReactFriends", "get-profiles usernames")
							return
						}

						const users = profiles.filter(isFriendProfile)

						if (users.length !== profiles.length) {
							answerChanged(request, "initReactFriends", "get-profiles usernames")
						}

						for (const user of users) {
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
						const children = isElement(result) ? result.props.children : undefined
						const card = Array.isArray(children) ? children[0] : undefined

						if (
							Array.isArray(children) &&
							isElement(card) &&
							str(card.props.className)?.includes("in-game-friend-card")
						) {
							children[0] = reactHook.createElement("a", {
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
					} else {
						answerChanged(request, "filterGames", "similar games")
					}
				} else if (charts) {
					// get-sort-ids shares the address and answers without games.
					const sorts = answer["sorts"] ?? [json]

					for (const sort of Array.isArray(sorts) ? sorts : []) {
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
					answerChanged(request, "homeRows", "omni-recommendation sorts")
					return
				}

				contentScript.send("homeRows", sorts.map(homeRow))

				const hidden = parseStringList(settings.home?.hiddenRows)

				for (let i = sorts.length - 1; i >= 0; i--) {
					if (hidden.includes(String(sorts[i]?.["topicId"]))) {
						sorts.splice(i, 1)
					}
				}

				const order = parseStringList(settings.home?.rowOrder)

				if (order.length) {
					sorts = applyRowOrder(sorts, (sort) => String(sort["topicId"]), order)
					answer["sorts"] = sorts
				}

				const keep = gameFilter()
				const hiddenCatalog = hiddenItem()

				if (keep || hiddenCatalog) {
					const metadata = fields(answer["contentMetadata"])
					const games: Json = fields(metadata?.["Game"]) ?? {}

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
						!parseStringList(settings.home.rowOrder).length
					) {
						const favoritesSort = sorts.find((x) => x["topicId"] === HomeTopic.Favorites)
						const continueSort = sorts.find((x) => x["topicId"] === HomeTopic.Continue)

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

			// Before any return: the hook must run on every render.
			const [isFocused, setIsFocused] = reactHook.react.useState(false)
			const original = props.className ?? ""
			const onMouseOver = props["onMouseOver"] ?? (() => {})
			const onMouseLeave = props["onMouseLeave"] ?? (() => {})

			if (typeof original !== "string" || !isFunction(onMouseOver) || !isFunction(onMouseLeave)) {
				shapeChanged("instantGameHoverAction", "hover-game-tile props")
				return
			}

			let className = original.replace(/\bfocused\b/, "")
			className += " btr-game-hover-fix"

			if (isFocused) {
				className += " focused"
			}

			props.className = className

			props["onMouseOver"] = new Proxy(onMouseOver, {
				apply(target, thisArg: unknown, args: unknown[]) {
					setIsFocused(true)
					return target.apply(thisArg, args)
				},
			})

			props["onMouseLeave"] = new Proxy(onMouseLeave, {
				apply(target, thisArg: unknown, args: unknown[]) {
					setIsFocused(false)
					return target.apply(thisArg, args)
				},
			})
		})
	},
} satisfies InjectedTable
