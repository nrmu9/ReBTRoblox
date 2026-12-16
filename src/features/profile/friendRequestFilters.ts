import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { friendsViewer } from "@/features/profile/viewer"
import { stateLayer } from "@/ui/stateLayer"
import { onEscape, showPopup } from "@/ui/layers"
import { exit } from "@/ui/motion"
import { html } from "@/dom/html"
import { formatNumber } from "@/util"
import { getHeadshots } from "@/features/profile/social"
import { labelRequestCard } from "@/features/profile/friendRequestCards"
import {
	answerRequest,
	listenForRequests,
	loadAllRequests,
	loadJoinDates,
	loadNames,
	loadProfileNames,
	onRequestsChanged,
	requestsSoFar,
	requestsVersion,
	type RequesterName,
} from "@/features/profile/friendRequests"
import {
	DEFAULT_VIEW,
	isDefaultView,
	needsJoinDates,
	ORIGIN_CHOICES,
	viewRequests,
	type FriendRequest,
	type RequestSort,
	type RequestView,
} from "@/features/profile/friendRequestFacts"
import { on } from "@/dom/events"
import { req, find } from "@/dom/query"
import { robloxPager } from "@/ui/legacyPager"
import { games, presence } from "@/api/cache"
import { Presence } from "@/api/enums"
import type { GameDetails } from "@/api/endpoints/games"
import type { RobloxPresence } from "@/api/helpers"

// As many as Roblox's own list shows on a page.
const PAGE_SIZE = 18

const CHIP =
	"relative clip group/interactable focus-visible:outline-focus cursor-pointer flex justify-center items-center radius-circle stroke-none padding-left-medium padding-right-medium height-800 text-label-medium gap-xsmall"
const CHIP_ON = "bg-inverse-surface-0 content-inverse-emphasis"
const CHIP_OFF = "bg-shift-300 content-action-utility"
const MENU =
	"foundation-web-menu bg-surface-100 stroke-standard stroke-default shadow-transient-high radius-large"
const MENU_ITEM =
	"relative clip group/interactable focus-visible:outline-focus foundation-web-menu-item flex items-center cursor-pointer stroke-none bg-none text-align-x-left width-full text-body-large padding-x-large padding-y-medium gap-x-large radius-medium"

// Roblox's own badge, drawn small for cards ReBTRoblox makes.
const VERIFIED_BADGE =
	"data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28'%3E%3Crect x='5.9' width='22.9' height='22.9' transform='rotate(15 5.9 0)' fill='%230066FF'/%3E%3Cpath d='M20.5 8.8a1.5 1.5 0 0 1 0 2.1l-8.7 8.8-4.4-4.4a1.5 1.5 0 0 1 2.2-2.2l2.2 2.2 6.6-6.5a1.5 1.5 0 0 1 2.1 0z' fill='white'/%3E%3C/svg%3E"

interface Choice<T> {
	value: T
	label: string
}

const SORTS: Choice<RequestSort>[] = [
	{ value: "newest", label: "Newest first" },
	{ value: "oldest", label: "Oldest first" },
	{ value: "mutuals", label: "Most mutual friends" },
	{ value: "newAccounts", label: "Newest accounts" },
	{ value: "oldAccounts", label: "Oldest accounts" },
]

const ORIGINS: Choice<string>[] = [
	{ value: "any", label: "From anywhere" },
	...ORIGIN_CHOICES.map(({ value, label }) => ({ value, label })),
]

const AGES: Choice<number>[] = [
	{ value: 0, label: "Any account age" },
	{ value: -7, label: "Newer than a week" },
	{ value: -30, label: "Newer than a month" },
	{ value: 30, label: "Older than a month" },
	{ value: 365, label: "Older than a year" },
]

// Kept while the page is open, so coming back to the tab shows the same view.
let view: RequestView = { ...DEFAULT_VIEW }

const setChip = (chip: HTMLElement, active: boolean) => {
	chip.className = `${CHIP} ${active ? CHIP_ON : CHIP_OFF} btr-request-chip`
	chip.setAttribute("aria-pressed", String(active))
}

const OPEN_MENU = ".btr-request-menu:not([data-state=closed])"
const MENU_GAP = 4

let menuLayer: AbortController | null = null

const closeMenus = () => {
	menuLayer?.abort()
	menuLayer = null
	document.querySelectorAll(OPEN_MENU).forEach((menu) => void exit(menu))
}

const dropdownChip = <T>(choices: Choice<T>[], current: () => T, pick: (value: T) => void) => {
	const holder = html`<div class="btr-request-chip-holder">
		<button type="button" aria-haspopup="menu">
			<span class="text-no-wrap btr-request-chip-text"></span>
			<span class="btr-glyph btr-glyph-chevron" aria-hidden="true"></span>
		</button>
	</div>`
	const chip = req(holder, "button")
	chip.prepend(stateLayer())

	const update = () => {
		const value = current()
		req(chip, ".btr-request-chip-text").textContent =
			choices.find((choice) => choice.value === value)?.label ?? ""
		setChip(chip, value !== choices[0]?.value)
	}

	let shown: HTMLElement | null = null

	on(chip, "click", (event: MouseEvent) => {
		event.stopPropagation()
		const open = shown?.matches(OPEN_MENU)
		closeMenus()
		shown = null

		if (open) {
			return
		}

		const menu = html`<div role="menu" class="${MENU} btr-request-menu" data-state="open">
			<div role="group" class="padding-small"></div>
		</div>`

		for (const choice of choices) {
			const item = html`<button type="button" role="menuitemradio" class="${MENU_ITEM}">
				<span class="foundation-web-menu-item-title text-no-wrap"></span>
				<span class="btr-glyph btr-glyph-check" aria-hidden="true"></span>
			</button>`
			item.prepend(stateLayer())
			req(item, ".foundation-web-menu-item-title").textContent = choice.label
			item.setAttribute("aria-checked", String(choice.value === current()))
			on(item, "click", (ev: MouseEvent) => {
				ev.stopPropagation()
				closeMenus()
				pick(choice.value)
				update()
			})
			req(menu, "[role=group]").append(item)
		}

		// Under the chip, against the whole page so it scrolls with it.
		const rect = holder.getBoundingClientRect()
		menu.style.top = `${rect.bottom + scrollY + MENU_GAP}px`
		menu.style.left = `${rect.left + scrollX}px`
		showPopup(menu, chip)
		shown = menu

		menuLayer = new AbortController()
		onEscape(() => {
			const hadFocus = menu.contains(document.activeElement)
			closeMenus()

			if (hadFocus) {
				chip.focus()
			}
		}, menuLayer.signal)

		// A click has no detail only from the keyboard, where focus should follow.
		if (!event.detail) {
			find(menu, "[aria-checked=true]")?.focus()
		}
	})

	update()
	return { element: holder, update }
}

const toggleChip = (label: string, current: () => boolean, flip: () => void) => {
	const chip = html`<button type="button"><span class="text-no-wrap"></span></button>`
	chip.prepend(stateLayer())
	req(chip, "span.text-no-wrap").textContent = label

	const update = () => setChip(chip, current())

	on(chip, "click", () => {
		flip()
		update()
	})

	update()
	return { element: chip, update }
}

const mutualText = (count: number) => `${formatNumber(count)} mutual friend${count === 1 ? "" : "s"}`

const STATUS_ICONS: Record<number, string> = {
	[Presence.Online]: "online icon-online",
	[Presence.InGame]: "game icon-game",
	[Presence.InStudio]: "studio icon-studio",
}

interface CardFacts {
	names: ReadonlyMap<number, RequesterName>
	images: ReadonlyMap<number, string>
	presences: ReadonlyMap<number, RobloxPresence>
	experiences: ReadonlyMap<number, GameDetails>
}

/** What cards show besides the requests themselves. */
const loadCardFacts = async (requests: readonly FriendRequest[]): Promise<CardFacts> => {
	const ids = requests.map((request) => request.userId)
	const universes = requests.flatMap((request) => (request.universeId === null ? [] : [request.universeId]))

	const [images, names, presences, experiences] = await Promise.all([
		getHeadshots(ids, "150x150", true),
		loadProfileNames(ids),
		presence.list(ids).catch(() => []),
		universes.length ? games.list(universes).catch(() => []) : [],
	])

	return {
		names,
		images,
		presences: new Map(presences.map((found) => [found.userId, found])),
		experiences: new Map(experiences.map((game) => [game.id, game])),
	}
}

/** Roblox's own request card, except a deleted account still links to its profile. */
const makeCard = (request: FriendRequest, facts: CardFacts) => {
	const profile = `/users/${request.userId}/profile`
	const name = facts.names.get(request.userId)
	const deleted = !name || name.deleted === true
	const shown = deleted ? null : name
	const card = html`<li class="list-item avatar-card btr-request-card">
		<div class="avatar-card-container">
			<div class="avatar-card-content">
				<div class="avatar avatar-card-fullbody">
					<a href="${profile}" class="avatar-card-link">
						<span class="thumbnail-2d-container avatar-card-image"></span>
					</a>
					<div class="avatar-status"></div>
				</div>
				<div class="avatar-card-caption">
					<span>
						<div class="avatar-name-container">
							<a href="${profile}" class="text-overflow avatar-name"
								>${shown?.displayName ?? "Account Deleted"}</a
							>
						</div>
						<div class="avatar-card-label">@${shown?.name ?? "Account Deleted"}</div>
					</span>
				</div>
			</div>
			<div class="avatar-card-btns">
				<button type="button" class="ignore-friend btn-secondary-md btn-min-width">Ignore</button>
				<button type="button" class="accept-friend btn-cta-md btn-min-width">Accept</button>
			</div>
		</div>
	</li>`

	card.id = String(request.userId)
	card.dataset["userId"] = String(request.userId)

	// Roblox's own cards show its broken picture for a user it won't draw.
	const picture = req(card, ".avatar-card-image")
	const image = facts.images.get(request.userId)

	if (image) {
		picture.append(html`<img src="${image}" alt="" />`)
	} else {
		picture.classList.add("icon-broken")
	}

	const found = facts.presences.get(request.userId)
	const icon = STATUS_ICONS[found?.userPresenceType ?? Presence.Offline]
	if (icon) {
		const status = html`<span data-testid="presence-icon" class="${icon}"></span>`
		if (found?.lastLocation) {
			status.title = found.lastLocation
		}
		req(card, ".avatar-status").append(status)
	}

	const nameRow = req(card, ".avatar-name-container")

	if (shown?.verified) {
		nameRow.append(
			html`<img class="verified-badge-friends-img" src="${VERIFIED_BADGE}" alt="Verified badge" />`,
		)
	}

	if (shown?.plus) {
		nameRow.append(
			html`<span
				aria-hidden="true"
				data-testid="foundation-web-icon"
				class="grow-0 shrink-0 basis-auto icon icon-regular-roblox-plus size-[var(--icon-size-small)] icon-display-name-badge-plus"
				aria-label="Roblox Plus subscriber"
			></span>`,
		)
	}

	if (deleted) {
		req(card, ".avatar-card-caption > span").append(html`<div class="avatar-card-label">Inactive</div>`)
	}

	// One footer like Roblox's: mutual friends first, then the experience it came from.
	const experience = request.universeId === null ? null : facts.experiences.get(request.universeId)
	const caption = req(card, ".avatar-card-caption")

	if (request.mutuals > 0) {
		caption.append(
			html`<div class="avatar-card-footer avatar-card-label">
				<span class="tooltip-container"
					><span class="mutual-friends-tooltip-label">${mutualText(request.mutuals)}</span></span
				>
			</div>`,
		)
	} else if (experience) {
		const footer = html`<div class="avatar-card-footer avatar-card-label"></div>`
		footer.append(
			"Sent from ",
			html`<a href="/games/${experience.rootPlaceId}" class="text-link avatar-card-footer-link"
				>${experience.name}</a
			>`,
		)
		caption.append(footer)
	}

	labelRequestCard(card, request)

	const buttons = req(card, ".avatar-card-btns")
	// A deleted account can't become a friend, but its request can still be cleared.
	req<HTMLButtonElement>(buttons, ".accept-friend").disabled = deleted

	const answer = async (accept: boolean) => {
		buttons.querySelectorAll("button").forEach((button) => (button.disabled = true))
		find(buttons, ":scope > .btr-request-answered")?.remove()

		if (!(await answerRequest(request.userId, accept))) {
			buttons.querySelectorAll("button").forEach((button) => (button.disabled = false))
			req<HTMLButtonElement>(buttons, ".accept-friend").disabled = deleted
			buttons.prepend(html`<span class="text-error btr-request-answered">Something went wrong</span>`)
		}
	}

	on(req(buttons, ".ignore-friend"), "click", () => answer(false))
	on(req(buttons, ".accept-friend"), "click", () => answer(true))

	return card
}

/** Holds a card's place while the requests load, so the page doesn't jump when they arrive. */
const placeholderCard = () => {
	const card = html`<li class="list-item avatar-card btr-request-card btr-request-placeholder">
		<div class="avatar-card-container">
			<div class="avatar-card-content">
				<div class="avatar avatar-card-fullbody">
					<span class="thumbnail-2d-container avatar-card-image shimmer"></span>
				</div>
				<div class="avatar-card-caption">
					<span>
						<div class="shimmer btr-request-skeleton"></div>
						<div class="shimmer btr-request-skeleton"></div>
						<div class="shimmer btr-request-skeleton"></div>
					</span>
				</div>
			</div>
			<div class="avatar-card-btns">
				<button type="button" class="btn-secondary-md btn-min-width" disabled>Ignore</button>
			</div>
		</div>
	</li>`
	card.setAttribute("aria-hidden", "true")
	return card
}

const contentOf = (bar: Element) => bar.closest(".friends-content")

const NATIVE_LIST = "ul.hlist:not(.btr-request-results)"

/** Rayward keeps one badge per user, so it must not take the hidden list for a friend list too. */
const disguise = (list: Element) => list.classList.remove("avatar-cards")

const hideNative = (content: Element) => {
	content.classList.add("btr-requests-filtered")
	content.querySelectorAll(`:scope > ${NATIVE_LIST}`).forEach(disguise)
}

const showNative = (content: Element | null) => {
	content?.classList.remove("btr-requests-filtered")
	content?.querySelectorAll(`:scope > ${NATIVE_LIST}`).forEach((list) => list.classList.add("avatar-cards"))
	content
		?.querySelectorAll(".btr-request-results, .btr-request-pager")
		.forEach((element) => element.remove())
}

const onRequestsTab = () => location.hash.includes("friend-requests")

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches

const LEAVE: Keyframe[] = [
	{ opacity: 1, transform: "scale(1)" },
	{ opacity: 0, transform: "scale(0.94)" },
]
const ENTER: Keyframe[] = [
	{ opacity: 0, transform: "scale(0.94)" },
	{ opacity: 1, transform: "scale(1)" },
]
const EASE = "cubic-bezier(0.2, 0, 0, 1)"

const finished = (animations: readonly Animation[]) =>
	Promise.all(animations.map((animation) => animation.finished.catch(() => {})))

const childrenOf = (list: Element) => {
	const children: HTMLElement[] = []
	list.querySelectorAll<HTMLElement>(":scope > li").forEach((child) => children.push(child))
	return children
}

/** Fades out the cards that go, then slides the rest to their new places. */
const moveCards = async (list: HTMLElement, next: readonly HTMLElement[]) => {
	const current = childrenOf(list)
	const keep = new Set(next)
	const leaving = current.filter((card) => !keep.has(card))

	current.forEach((card) => card.getAnimations().forEach((animation) => animation.finish()))
	await finished(
		leaving.map((card) => card.animate(LEAVE, { duration: 180, easing: "ease-in", fill: "forwards" })),
	)

	const before = new Map(current.map((card) => [card, card.getBoundingClientRect()]))
	list.replaceChildren(...next)

	const moves: Animation[] = []
	for (const card of next) {
		const was = before.get(card)

		if (!was) {
			moves.push(card.animate(ENTER, { duration: 220, delay: 120, easing: EASE, fill: "backwards" }))
			continue
		}

		const now = card.getBoundingClientRect()
		const dx = was.left - now.left

		// A card that wraps to the row above comes in from that row's end rather than across the others.
		const keyframes =
			was.top === now.top
				? [{ transform: `translateX(${dx}px)` }, { transform: "none" }]
				: [
						{ opacity: 0, transform: `translateX(${now.width / 2}px)` },
						{ opacity: 1, transform: "none" },
					]

		if (dx || was.top !== now.top) {
			moves.push(card.animate(keyframes, { duration: 300, easing: EASE }))
		}
	}

	await finished(moves)
}

const attach = (header: Element, signal: AbortSignal) => {
	// Trusted friend requests are a list of their own above this one.
	if (
		header.closest(".trusted-friend-requests-section") ||
		header.parentElement?.querySelector(".btr-request-filters")
	) {
		return
	}

	const bar = html`<div class="btr-request-filters">
		<div class="btr-request-chips"></div>
		<span class="btr-request-status text-body-medium content-muted" role="status"></span>
	</div>`
	const status = req(bar, ".btr-request-status")
	const list = html`<ul class="hlist avatar-cards btr-request-results"></ul>`
	let ready = false
	// The pager asks for its first page as it's made, before there's anything to show.
	const pager = robloxPager({ pages: 1, show: (to) => ready && goTo(to) })
	pager.classList.add("btr-request-pager")

	let run = 0
	let version = -1
	// The view in order, pending requests only.
	let entries: FriendRequest[] = []
	let joined = new Map<number, number>()
	let verified = new Set<number>()
	const checked = new Set<number>()
	let all = 0
	let complete = false
	let page = 1
	let shown: string | null = null
	// The cards on screen, by user.
	const cards = new Map<number, HTMLElement>()

	const updateStatus = () => {
		const count = formatNumber(entries.length)

		if (!complete) {
			status.textContent = `Loading requests… ${formatNumber(all)}`
		} else if (isDefaultView(view)) {
			status.textContent = `${count} request${entries.length === 1 ? "" : "s"}`
		} else {
			status.textContent = entries.length ? `${count} of ${formatNumber(all)}` : "No requests match"
		}
	}

	const pages = () => Math.max(1, Math.ceil(entries.length / PAGE_SIZE))

	const showPlaceholders = (content: Element) => {
		const listed = Number(
			/\d+/.exec(content.querySelector(".request-tab-header h2")?.textContent ?? "")?.[0],
		)
		const places = Number.isFinite(listed) && listed > 0 ? Math.min(listed, PAGE_SIZE) : PAGE_SIZE
		cards.clear()
		shown = null
		list.replaceChildren(...Array.from({ length: places }, placeholderCard))
		pager.setPages(1)
	}

	// Renders one at a time, so animations never overlap.
	let queue = Promise.resolve()
	const schedule = (task: () => Promise<void>) => {
		queue = queue.then(task).catch(() => {})
		return queue
	}

	const render = async (token: number, paged: boolean) => {
		page = Math.min(Math.max(1, page), pages())
		pager.setPages(pages())
		pager.setPage(page)

		const slice = entries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
		const key = slice.map((request) => request.userId).join()

		if (key === shown && !paged) {
			return
		}

		const fresh = slice.filter((request) => !cards.has(request.userId))
		if (fresh.length) {
			const cardFacts = await loadCardFacts(fresh)
			fresh.forEach((request) => cards.set(request.userId, makeCard(request, cardFacts)))
		}

		if (token !== run || !list.isConnected) {
			return
		}

		const next = slice.flatMap((request) => cards.get(request.userId) ?? [])

		const animate = shown !== null && !paged && !still()
		shown = key

		if (animate) {
			await moveCards(list, next)
		} else {
			list.replaceChildren(...next)
		}

		const kept = new Set<number>(slice.map((request) => request.userId))
		cards.forEach((_, userId) => !kept.has(userId) && cards.delete(userId))

		// Paged from the pager below, so the new page starts at the top.
		const top = list.getBoundingClientRect().top
		const headerBottom = document.querySelector("#header")?.getBoundingClientRect().bottom ?? 0
		if (paged && top < headerBottom) {
			window.scrollBy(0, top - headerBottom - 12)
		}

		// The next pages are ready by the time they're asked for.
		const ahead = entries.slice(page * PAGE_SIZE, (page + 2) * PAGE_SIZE)
		if (ahead.length) {
			void loadCardFacts(ahead).catch(() => {})
		}
	}

	const goTo = (to: number) => {
		const token = run
		void schedule(async () => {
			page = to
			await render(token, true)
		})
	}

	// Brings the view up to date with what's loaded and what's still pending.
	const sync = async (token: number) => {
		const loaded = requestsSoFar()

		if (!loaded || token !== run) {
			return
		}

		const unchecked = loaded.requests
			.filter((request) => !checked.has(request.userId))
			.map((r) => r.userId)
		const needsDates = needsJoinDates(view)

		if (unchecked.length && (needsDates || view.verifiedOnly)) {
			const [dates, names] = await Promise.all([
				needsDates ? loadJoinDates(unchecked) : null,
				view.verifiedOnly ? loadNames(unchecked) : null,
			])

			if (token !== run) {
				return
			}

			dates?.forEach((date, userId) => joined.set(userId, date))
			names?.forEach((name, userId) => name.verified && verified.add(userId))
		}

		unchecked.forEach((userId) => checked.add(userId))
		complete = loaded.complete
		all = loaded.requests.length

		// Newest first can show what's loaded, since Roblox's order is close to it. Other orders need everything.
		const early = view.sort === "newest" && loaded.pagesRead > 0
		if (!complete && !early) {
			updateStatus()
			return
		}

		entries = viewRequests(loaded.requests, view, { joined, verified }, Date.now())
		updateStatus()

		if (!entries.length) {
			// The placeholders stay until something matches or everything is loaded.
			if (complete) {
				cards.clear()
				shown = ""
				list.replaceChildren()
				pager.setPages(1)
			}
			return
		}

		await render(token, false)
	}

	let dirty = false
	let syncing = false
	const requestSync = () => {
		dirty = true

		if (syncing) {
			return
		}

		syncing = true
		void schedule(async () => {
			while (dirty) {
				dirty = false
				await sync(run)
			}
		}).finally(() => {
			syncing = false
			if (dirty) {
				requestSync()
			}
		})
	}

	const build = () => {
		run++
		const content = contentOf(bar)
		reset.hidden = isDefaultView(view)

		if (!content || !onRequestsTab()) {
			return
		}

		hideNative(content)
		content.append(list, pager)
		version = requestsVersion()
		entries = []
		joined = new Map()
		verified = new Set()
		checked.clear()
		page = 1

		if (
			!list.querySelector(".btr-request-card:not(.btr-request-placeholder)") ||
			!requestsSoFar()?.complete
		) {
			showPlaceholders(content)
		} else {
			shown = null
		}

		status.textContent = "Loading requests…"
		const token = run
		void loadAllRequests().then((requests) => {
			if (token === run && !requests && version === requestsVersion() && !requestsSoFar()) {
				status.textContent = "Couldn't load your requests"
				showNative(content)
			}
		})
		requestSync()
	}

	// A request arrived, loaded or stopped being pending, here or anywhere else.
	const refresh = () => {
		if (!list.isConnected || version === -1) {
			return
		}

		if (version !== requestsVersion()) {
			build()
			return
		}

		requestSync()
	}

	const apply = () => build()

	const chips = [
		dropdownChip(
			SORTS,
			() => view.sort,
			(sort) => {
				view = { ...view, sort }
				apply()
			},
		),
		dropdownChip(
			ORIGINS,
			() => view.origin,
			(origin) => {
				view = { ...view, origin }
				apply()
			},
		),
		dropdownChip(
			AGES,
			() => view.accountDays,
			(accountDays) => {
				view = { ...view, accountDays }
				apply()
			},
		),
		toggleChip(
			"Mutual friends",
			() => view.withMutuals,
			() => {
				view = { ...view, withMutuals: !view.withMutuals }
				apply()
			},
		),
		toggleChip(
			"Verified",
			() => view.verifiedOnly,
			() => {
				view = { ...view, verifiedOnly: !view.verifiedOnly }
				apply()
			},
		),
	]

	const reset = html<HTMLButtonElement>`<button type="button" class="btr-request-reset text-label-medium">
		Reset
	</button>`
	on(reset, "click", () => {
		view = { ...DEFAULT_VIEW }
		chips.forEach((chip) => chip.update())
		apply()
	})

	reset.hidden = isDefaultView(view)
	req(bar, ".btr-request-chips").append(...chips.map((chip) => chip.element), reset)
	header.after(bar)

	const outside = (event: Event) => {
		const target = event.target instanceof Element ? event.target : null

		if (!target || (!bar.contains(target) && !target.closest(".btr-request-menu"))) {
			closeMenus()
		}
	}
	document.addEventListener("pointerdown", outside, true)
	const stopListening = onRequestsChanged(refresh)

	const cleanup = () => {
		run++
		closeMenus()
		stopListening()
		document.removeEventListener("pointerdown", outside, true)
		window.removeEventListener("hashchange", switchTab)
	}

	// The tabs share one section, so this list must not stay for another tab.
	const switchTab = () => {
		if (!bar.isConnected) {
			cleanup()
		} else if (!onRequestsTab()) {
			run++
			version = -1
			showNative(contentOf(bar))
		} else {
			apply()
		}
	}

	ready = true
	window.addEventListener("hashchange", switchTab, { signal })
	signal.addEventListener("abort", () => {
		showNative(contentOf(bar))
		bar.remove()
		cleanup()
	})

	apply()
}

export const initRequestFilters = (signal: AbortSignal): void => {
	listenForRequests()
	watch("#friends-web-app .request-tab-header", (header) => attach(header, signal), { signal })
	watch(`.btr-requests-filtered > ${NATIVE_LIST}`, disguise, { early: true, signal })
}

export const friendRequestFiltersFeature = defineFeature({
	id: "friendRequestFilters",
	settings: "profile.friendRequestFilters",
	pages: "friends",
	async run(ctx) {
		if ((await friendsViewer(ctx))?.own) {
			initRequestFilters(ctx.signal)
		}
	},
})
