import { defineFeature } from "@/runtime/define"
import { STATE_LAYER } from "@/ui/stateLayer"
import { html } from "@/dom/html"
import { watch } from "@/dom/watch"
import { injectScript } from "@/platform/messaging"
import { formatNumber } from "@/util"
import { loggedInUserPromise } from "@/runtime/user"
import { SETTINGS } from "@/platform/settings"
import { shortCount, votePercent } from "@/features/home/continueOrder"
import {
	friendsBefore,
	itemPrice,
	matchFriends,
	personQuery,
	splitMatch,
	type Friend,
	type HistoryEntry,
} from "@/features/search/match"
import {
	findUsername,
	getPresences,
	getThumb,
	knownFriends,
	searchGames,
	searchItems,
	updateFriends,
	type FoundGame,
	type FoundItem,
	type FoundUser,
	type Presence,
	type ThumbType,
} from "@/features/search/sources"
import { refreshSearchHistory, rememberSearch, watchSearchHistory } from "@/features/search/history"
import { appendSubplace } from "@/features/social/subplaceName"
import { isShownGame, isShownItem } from "@/features/hiding/quickSearch"

const SEARCH_BOX = "#navbar-universal-search, .navbar-search"
const CONTAINER_ID = "btr-fastsearch-container"

const MAX_FRIENDS = 4
const MAX_GAMES = 2
const MAX_ITEMS = 2
// Same timing as RoValra. The cheap name lookup waits briefly and the searches wait for a pause in typing.
const USER_DELAY = 100
const USER_RETRY_DELAY = 1000
const SEARCH_DELAY = 300
const MIN_SEARCH_LENGTH = 2

const PRESENCE_ONLINE = 1
const PRESENCE_IN_GAME = 2
const PRESENCE_STUDIO = 3

const VERIFIED_BADGE =
	"data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28' fill='none'%3E%3Cg clip-path='url(%23clip0_8_46)'%3E%3Crect x='5.88818' width='22.89' height='22.89' transform='rotate(15 5.88818 0)' fill='%230066FF'/%3E%3Cpath fill-rule='evenodd' clip-rule='evenodd' d='M20.543 8.7508L20.549 8.7568C21.15 9.3578 21.15 10.3318 20.549 10.9328L11.817 19.6648L7.45 15.2968C6.85 14.6958 6.85 13.7218 7.45 13.1218L7.457 13.1148C8.058 12.5138 9.031 12.5138 9.633 13.1148L11.817 15.2998L18.367 8.7508C18.968 8.1498 19.942 8.1498 20.543 8.7508Z' fill='white'/%3E%3C/g%3E%3Cdefs%3E%3CclipPath id='clip0_8_46'%3E%3Crect width='28' height='28' fill='white'/%3E%3C/clipPath%3E%3C/defs%3E%3C/svg%3E"

interface SearchInfo {
	input: HTMLInputElement
	list: HTMLElement
	container: HTMLElement
	selectedClass: string
}

const getInfo = (): SearchInfo | null => {
	// Roblox can render more than one search box. A narrow window gets its own.
	const boxes = Array.from(document.querySelectorAll<HTMLElement>(SEARCH_BOX))
	const box =
		boxes.find((x) => x.contains(document.activeElement)) ??
		boxes.find((x) => x.getClientRects().length > 0) ??
		boxes[0]

	const input = box?.querySelector<HTMLInputElement>("input")
	const container = box?.querySelector<HTMLElement>(`#${CONTAINER_ID}`)
	const list = container?.parentElement

	if (!input || !container || !list) {
		return null
	}

	return {
		input,
		list,
		container,
		selectedClass: list.classList.contains("new-dropdown-menu") ? "new-selected" : "selected",
	}
}

const ourRows = (info: SearchInfo) => Array.from(info.container.children) as HTMLElement[]

const selectedRow = (info: SearchInfo) =>
	info.list.querySelector<HTMLElement>(
		`:scope > .${info.selectedClass}, :scope > #${CONTAINER_ID} > .${info.selectedClass}`,
	)

const select = (info: SearchInfo, row: Element | null) => {
	for (const other of Array.from(info.list.querySelectorAll(`.${info.selectedClass}`))) {
		if (other !== row) {
			other.classList.remove(info.selectedClass)
		}
	}

	row?.classList.add(info.selectedClass)
}

/** Text with the typed part in bold, as Roblox's own suggestions do. */
const highlighted = (text: string, query: string): Node[] => {
	const [before, match, after] = splitMatch(text, query)
	const bold = document.createElement("b")
	bold.textContent = match
	return [document.createTextNode(before), bold, document.createTextNode(after)]
}

interface Row {
	li: HTMLElement
	entry: HistoryEntry
	thumb: { type: ThumbType; id: number }
	/** Enter only opens it once it's picked. */
	notFirst?: boolean
}

const makeRow = (key: string, entry: HistoryEntry, thumb: Row["thumb"], round: boolean): Row => {
	const li = html`<li class="navbar-search-option rbx-clickable-li btr-qs-row" data-key="${key}">
		<a class="btr-qs-anchor" href="${entry.url}">
			<span class="btr-qs-thumb ${round ? "radius-circle" : "radius-medium"} bg-shift-200">
				<img class="${round ? "radius-circle" : "radius-medium"}" alt="" hidden />
			</span>
			<span class="btr-qs-text">
				<span class="btr-qs-title text-truncate-end"></span>
				<span class="btr-qs-sub text-truncate-end"></span>
			</span>
		</a>
	</li>`

	return { li, entry, thumb }
}

const part = (row: Row, name: "thumb" | "title" | "sub" | "anchor") =>
	row.li.querySelector(`.btr-qs-${name}`) as HTMLElement

const loadThumb = (row: Row) => {
	const img = part(row, "thumb").querySelector("img")

	void getThumb(row.thumb.type, row.thumb.id).then((url) => {
		if (!url || !img) {
			return
		}

		row.entry.thumb = url

		if (img.getAttribute("src") !== url) {
			img.onload = () => (img.hidden = false)
			// Dropping the src lets the next draw try again.
			img.onerror = () => img.removeAttribute("src")
			img.src = url
			img.hidden = !img.complete
		}
	})
}

const showPresence = (row: Row, userId: number, presence: Presence) => {
	const status = ["", "online", "game", "studio"][presence.type]
	part(row, "thumb").querySelector(".btr-qs-status")?.remove()

	if (!status) {
		return
	}

	part(row, "thumb").append(html`<span class="btr-qs-status btr-qs-status-${status}"></span>`)

	if (presence.type !== PRESENCE_IN_GAME) {
		return
	}

	if (presence.place) {
		const sub = part(row, "sub")
		const playing = html`<span class="btr-qs-playing">${presence.place}</span>`
		sub.append(" · ", playing)

		if (SETTINGS.get("profile.currentSubplace")) {
			void appendSubplace(playing, presence.placeId)
		}
	}

	if (presence.placeId) {
		const join = html<HTMLButtonElement>`<button
			type="button"
			class="btr-qs-join foundation-web-button relative clip group/interactable cursor-pointer flex items-center justify-center stroke-none select-none radius-medium text-label-small height-600 padding-x-small bg-action-emphasis content-action-emphasis"
		>
			<span aria-hidden="true" class="${STATE_LAYER}"></span>
			<span class="text-no-wrap">Join</span>
		</button>`

		join.addEventListener("mousedown", (ev) => ev.preventDefault())
		join.addEventListener("click", (ev) => {
			ev.preventDefault()
			ev.stopPropagation()
			injectScript.call("fastsearchFollowPlayer", userId)
		})

		part(row, "anchor").append(join)
	}
}

const userRow = (user: Friend | FoundUser, query: string, friend: boolean): Row => {
	const row = makeRow(
		`user:${user.id}`,
		{
			kind: "user",
			label: user.displayName,
			url: `https://www.roblox.com/users/${user.id}/profile`,
		},
		{ type: "AvatarHeadShot", id: user.id },
		true,
	)

	const title = part(row, "title")
	title.append(...highlighted(user.displayName, query))

	if (user.verified) {
		title.append(
			html`<img class="btr-qs-verified" src="${VERIFIED_BADGE}" alt="Verified" title="Verified" />`,
		)
	}

	const sub = part(row, "sub")
	sub.append(
		"@",
		...highlighted(user.name, user.displayName.toLowerCase().includes(query.toLowerCase()) ? "" : query),
	)

	if ("formerName" in user && user.formerName) {
		sub.append(" · Formerly ", html`<b>${user.formerName}</b>`)
	}

	if (friend) {
		sub.append(" · Friend")
	}

	return row
}

// Foundation icons, because the older game card sprites aren't on Roblox's Next.js pages.
const statsLabel = (icon: string, text: string) => [
	html`<span class="icon icon-filled-${icon} btr-qs-icon"></span>`,
	html`<span class="btr-qs-stat">${text}</span>`,
]

const gameRow = (game: FoundGame, query: string): Row => {
	const row = makeRow(
		`game:${game.universeId}`,
		{ kind: "game", label: game.name, url: game.url },
		{ type: "GameIcon", id: game.universeId },
		false,
	)

	part(row, "title").append(...highlighted(game.name, query))
	part(row, "sub").append(
		...statsLabel("thumb-up", votePercent(game.upVotes, game.downVotes)),
		...statsLabel("person", shortCount(game.playing)),
	)

	return row
}

const itemRow = (item: FoundItem, query: string): Row => {
	const row = makeRow(
		`item:${item.bundle ? "bundle" : "asset"}:${item.id}`,
		{
			kind: "item",
			label: item.name,
			url: item.url,
		},
		{ type: item.bundle ? "BundleThumbnail" : "Asset", id: item.id },
		false,
	)

	part(row, "title").append(...highlighted(item.name, query))

	const sub = part(row, "sub")
	const price = itemPrice(item)

	if (typeof price === "number") {
		sub.append(
			html`<span class="icon icon-regular-robux btr-qs-icon"></span>`,
			html`<span class="btr-qs-price">${formatNumber(price)}</span>`,
		)
	} else {
		sub.append(html`<span class="btr-qs-price">${price}</span>`)
	}

	if (item.creator) {
		sub.append(` · By ${item.creator}`)
	}

	return row
}

export const btrFastSearch = {
	init() {
		let query = ""
		let friends = knownFriends()
		let friendsAsked = false
		let found: { query: string; user: FoundUser | null } | null = null
		let shown: { query: string; games: FoundGame[]; items: FoundItem[] } | null = null
		let userTimer: ReturnType<typeof setTimeout> | undefined
		let searchTimer: ReturnType<typeof setTimeout> | undefined
		let userAbort: AbortController | null = null
		let searchAbort: AbortController | null = null
		// Arrow keys or the mouse picked a row since the last keystroke.
		let picked = false
		const rows = new Map<HTMLElement, Row>()
		// A row replaced between press and release never gets its click.
		let pressed = false
		let renderAfterPress = false

		const render = () => {
			if (pressed) {
				renderAfterPress = true
				return
			}

			const info = getInfo()
			if (!info) {
				return
			}

			const previous = selectedRow(info)
			const previousKey = previous && info.container.contains(previous) ? previous.dataset["key"] : null
			const next: Row[] = []

			if (query) {
				const person = personQuery(query)
				const matches = matchFriends(friends, person.name, MAX_FRIENDS, person.usernameOnly)
				next.push(...matches.map((match) => userRow(match.friend, person.name, true)))

				const user = found?.query === person.name.toLowerCase() ? found.user : null
				if (user && !matches.some((match) => match.friend.id === user.id)) {
					const friend = friends.some((other) => other.id === user.id)
					const row = userRow(user, person.name, friend)
					// Several words are more often a game or item, so Enter still searches for those.
					row.notFirst = !person.usernameOnly && person.name.includes(" ")
					next.splice(friendsBefore(matches, person), 0, row)
				}

				if (shown) {
					next.push(...shown.games.map((game) => gameRow(game, query)))
					next.push(...shown.items.map((item) => itemRow(item, query)))
				}
			}

			const before = new Map([...rows.values()].map((row) => [row.li.dataset["key"], row]))

			rows.clear()
			for (const row of next) {
				rows.set(row.li, row)

				// The old picture is reused so it doesn't blink on every keystroke.
				const old = before.get(row.li.dataset["key"])
				if (old) {
					part(row, "thumb").replaceWith(part(old, "thumb"))
				}

				loadThumb(row)
			}

			info.container.replaceChildren(...next.map((row) => row.li))

			const kept =
				picked && previousKey ? next.find((row) => row.li.dataset["key"] === previousKey) : null

			if (kept) {
				select(info, kept.li)
			} else if (!picked || previousKey || !selectedRow(info)) {
				// Enter opens a person like Fast User Search did. Otherwise it still searches.
				const person = next.find((row) => row.entry.kind === "user" && !row.notFirst)
				select(info, person?.li ?? info.container.nextElementSibling)
			}

			const people = next.filter((row) => row.entry.kind === "user")
			const presences = getPresences(people.map((row) => Number(row.li.dataset["key"]?.split(":")[1])))

			for (const row of people) {
				const userId = Number(row.li.dataset["key"]?.split(":")[1])

				void presences.get(userId)?.then((presence) => {
					if (
						presence &&
						row.li.isConnected &&
						presence.type >= PRESENCE_ONLINE &&
						presence.type <= PRESENCE_STUDIO
					) {
						showPresence(row, userId, presence)
					}
				})
			}
		}

		const lookUpUser = (name: string, again = true) => {
			const abort = (userAbort = new AbortController())

			void findUsername(name, abort.signal).then(
				(user) => {
					if (!abort.signal.aborted) {
						found = { query: name.toLowerCase(), user }
						render()
					}
				},
				() => {
					if (!abort.signal.aborted && again) {
						userTimer = setTimeout(lookUpUser, USER_RETRY_DELAY, name, false)
					}
				},
			)
		}

		const search = (text: string) => {
			const abort = (searchAbort = new AbortController())
			const none = Promise.resolve([])

			void Promise.all([
				SETTINGS.get("general.fastSearchGames")
					? searchGames(text, MAX_GAMES, abort.signal).catch(() => [])
					: none,
				SETTINGS.get("general.fastSearchItems")
					? searchItems(text, MAX_ITEMS, abort.signal).catch(() => [])
					: none,
			]).then(([games, items]) => {
				if (!abort.signal.aborted && text === query) {
					shown = {
						query: text,
						games: games.filter(isShownGame),
						items: items.filter(isShownItem),
					}
					render()
				}
			})
		}

		const loadFriends = () => {
			if (friendsAsked) {
				return
			}
			friendsAsked = true

			void loggedInUserPromise.then((me) => {
				if (me <= 0) {
					return
				}

				void updateFriends(me).then(
					(list) => {
						friends = list
						if (query) {
							render()
						}
					},
					() => {
						friendsAsked = false
					},
				)
			})
		}

		const press = (ev: PointerEvent) => {
			if (pressed || ev.button > 1 || !(ev.target as Element).closest?.(`#${CONTAINER_ID}`)) {
				return
			}

			pressed = true
			const released = new AbortController()

			const release = () => {
				released.abort()

				// The click comes right after the release.
				setTimeout(() => {
					pressed = false

					if (renderAfterPress) {
						renderAfterPress = false
						render()
					}
				}, 0)
			}

			window.addEventListener("pointerup", release, { capture: true, signal: released.signal })
			window.addEventListener("pointercancel", release, { capture: true, signal: released.signal })
		}

		const update = () => {
			const info = getInfo()
			const text = info?.input.value.trim() ?? ""

			// The same text is skipped only while its rows are still on screen.
			if (text === query && (!text || info?.container.firstElementChild)) {
				return
			}

			query = text
			picked = false
			clearTimeout(userTimer)
			clearTimeout(searchTimer)
			userAbort?.abort()
			searchAbort?.abort()
			loadFriends()

			const person = personQuery(text)

			if (found && found.query !== person.name.toLowerCase()) {
				found = null
			}

			const searching =
				!person.usernameOnly &&
				text.length >= MIN_SEARCH_LENGTH &&
				(SETTINGS.get("general.fastSearchGames") || SETTINGS.get("general.fastSearchItems"))

			// Older results stay until the new ones are in, so the list doesn't jump while typing.
			if (!text || !searching) {
				shown = null
			}

			render()

			if (person.isUsername) {
				userTimer = setTimeout(lookUpUser, USER_DELAY, person.name)
			}

			if (searching) {
				searchTimer = setTimeout(search, SEARCH_DELAY, text)
			}
		}

		const openRow = (row: Row) => {
			rememberSearch({ ...row.entry })
			window.location.href = row.entry.url
		}

		const rememberRobloxOption = (li: Element | null) => {
			const info = getInfo()
			const link = li?.querySelector<HTMLAnchorElement>("a[href]")
			const text = info?.input.value.trim()

			if (!link || !text || li?.closest(`#${CONTAINER_ID}`)) {
				return
			}

			const icon = Array.from(li?.querySelector(".navbar-list-option-icon")?.classList ?? []).find(
				(name) => /^icon-(regular|filled)-/.test(name),
			)

			rememberSearch({ kind: "text", label: text, url: new URL(link.href, location.href).href, icon })
		}

		const keyDown = (ev: KeyboardEvent) => {
			const info = getInfo()
			const selected = info && selectedRow(info)

			if (!info || !selected) {
				return
			}

			const ours = ourRows(info)
			const index = ours.indexOf(selected)

			if (ev.key === "Enter") {
				// Stops Roblox's own search. The row opens on keyup.
				if (index !== -1) {
					ev.preventDefault()
					ev.stopImmediatePropagation()
				}
				return
			}

			const up = ev.key === "ArrowUp" || (ev.key === "Tab" && ev.shiftKey)
			const down = ev.key === "ArrowDown" || (ev.key === "Tab" && !ev.shiftKey)

			if (!up && !down) {
				return
			}

			// Roblox tracks its own selection in its rows. When that should move too, the key is passed on.
			let next: Element | null = null
			let passOn = false

			if (index !== -1) {
				if (up) {
					next = (index > 0 ? ours[index - 1] : info.list.lastElementChild) ?? null
					passOn = index === 0
				} else {
					next =
						(index < ours.length - 1 ? ours[index + 1] : info.container.nextElementSibling) ??
						null
				}
			} else if (ours.length) {
				if (up && selected.previousElementSibling === info.container) {
					next = ours.at(-1) ?? null
				} else if (down && !selected.nextElementSibling) {
					next = ours[0] ?? null
					passOn = true
				}
			}

			if (next) {
				picked = true
				select(info, next)

				if (!passOn) {
					ev.preventDefault()
					ev.stopImmediatePropagation()
				}
			}
		}

		const keyUp = (ev: KeyboardEvent) => {
			if (ev.key !== "Enter") {
				return
			}

			const info = getInfo()
			const selected = info && selectedRow(info)
			const row = selected && rows.get(selected)

			if (row) {
				ev.preventDefault()
				ev.stopImmediatePropagation()
				openRow(row)
			} else if (selected) {
				rememberRobloxOption(selected)
			}
		}

		// Roblox keeps its first row marked while one of ours is. One of them has to give way.
		let fixing = false
		const tidyList = () => {
			if (fixing) {
				return
			}
			fixing = true

			setTimeout(() => {
				fixing = false

				const info = getInfo()

				// A remounted list comes back empty while the rows are still current.
				if (info && query && rows.size && !info.container.firstElementChild) {
					info.container.append(...rows.keys())
				}

				const ours = info?.container.querySelector(`:scope > .${info.selectedClass}`)
				const theirs = info?.list.querySelector(`:scope > .${info.selectedClass}`)

				if (info && ours && theirs) {
					if (theirs === info.container.nextElementSibling) {
						theirs.classList.remove(info.selectedClass)
					} else {
						ours.classList.remove(info.selectedClass)
					}
				}
			}, 0)
		}

		watch(SEARCH_BOX, (box) => {
			const isInput = (ev: Event) => ev.target instanceof HTMLInputElement

			box.addEventListener("keydown", (ev) => isInput(ev) && keyDown(ev as KeyboardEvent), true)
			box.addEventListener("keyup", (ev) => isInput(ev) && keyUp(ev as KeyboardEvent), true)
			box.addEventListener("pointerdown", (ev) => press(ev as PointerEvent), true)
			box.addEventListener("input", (ev) => isInput(ev) && update())
			box.addEventListener("focusin", (ev) => {
				if (isInput(ev)) {
					loadFriends()
					refreshSearchHistory()
				}
			})

			box.addEventListener("mouseover", (ev) => {
				const info = getInfo()
				const li = (ev.target as Element).closest?.(`#${CONTAINER_ID} > li`)

				if (info && li && !li.classList.contains(info.selectedClass)) {
					picked = true
					select(info, li)
				}
			})

			box.addEventListener(
				"click",
				(ev) => {
					const li = (ev.target as Element).closest?.("li")
					const row = li && rows.get(li as HTMLElement)

					if (row) {
						if (!(ev.target as Element).closest(".btr-qs-join")) {
							rememberSearch({ ...row.entry })
						}
					} else if (li?.closest(".new-dropdown-menu, .dropdown-menu")) {
						rememberRobloxOption(li)
					}
				},
				true,
			)

			new MutationObserver(tidyList).observe(box, {
				subtree: true,
				childList: true,
				attributes: true,
				attributeFilter: ["class"],
			})

			update()
		})

		watchSearchHistory()
		injectScript.call("fastsearch")
	},
}

export const fastSearchFeature = defineFeature({
	id: "fastSearch",
	settings: "general.fastSearch",
	pages: "www",
	live: false,
	run: () => btrFastSearch.init(),
})
