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
	onRequestsChanged,
	requestEnd,
	requestsVersion,
	type RequestEnd,
	type RequesterName,
} from "@/features/profile/friendRequests"
import {
	DEFAULT_VIEW,
	isDefaultView,
	needsJoinDates,
	ORIGIN_CHOICES,
	viewRequests,
	type FriendRequest,
	type RequestFacts,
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
import type { UserId } from "@/api/ids"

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

const END_TEXT: Record<RequestEnd, string> = {
	accepted: "Accepted",
	ignored: "Ignored",
	ended: "No longer pending",
}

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

/** What a page of cards shows besides the requests themselves. */
const loadCardFacts = async (page: readonly FriendRequest[]): Promise<CardFacts> => {
	const ids = page.map((request) => request.userId)
	const universes = page.flatMap((request) => (request.universeId === null ? [] : [request.universeId]))

	const [images, names, presences, experiences] = await Promise.all([
		getHeadshots(ids, "150x150"),
		loadNames(ids),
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

const showEnd = (buttons: Element, how: RequestEnd) =>
	buttons.replaceChildren(html`<span class="text-label btr-request-answered">${END_TEXT[how]}</span>`)

/** Roblox's own request card, except a deleted account still links to its profile. */
const makeCard = (request: FriendRequest, facts: CardFacts) => {
	const profile = `/users/${request.userId}/profile`
	const name = facts.names.get(request.userId)
	// Roblox answers nothing about a deleted account.
	const deleted = !name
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
								>${name?.displayName ?? "Account Deleted"}</a
							>
						</div>
						<div class="avatar-card-label">@${name?.name ?? "Account Deleted"}</div>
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

	const icon = STATUS_ICONS[facts.presences.get(request.userId)?.userPresenceType ?? Presence.Offline]
	if (icon) {
		req(card, ".avatar-status").append(html`<span class="${icon}"></span>`)
	}

	if (name?.verified) {
		req(card, ".avatar-name-container").append(
			html`<img class="verified-badge-friends-img" src="${VERIFIED_BADGE}" alt="Verified badge" />`,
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
	const ended = requestEnd(request.userId)

	if (ended) {
		showEnd(buttons, ended)
		return card
	}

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
					<span class="thumbnail-2d-container avatar-card-image"></span>
				</div>
				<div class="avatar-card-caption"><span></span></div>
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

const showNative = (content: Element | null) => {
	content?.classList.remove("btr-requests-filtered")
	content
		?.querySelectorAll(".btr-request-results, .btr-request-pager")
		.forEach((element) => element.remove())
}

const onRequestsTab = () => location.hash.includes("friend-requests")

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
	const pager = robloxPager({ pages: 1, show: (page) => ready && void showPage(page, run, true) })
	pager.classList.add("btr-request-pager")

	let run = 0
	let built = -1
	// The view in order. Answered requests keep their place until the view is built again.
	let entries: FriendRequest[] = []
	let facts: RequestFacts = { joined: new Map(), verified: new Set() }
	let all = 0
	let page = 1
	let shown: string | null = null

	const pendingCount = (requests: readonly FriendRequest[]) =>
		requests.filter((request) => !requestEnd(request.userId)).length

	const updateStatus = () => {
		const left = pendingCount(entries)
		status.textContent = isDefaultView(view)
			? `${formatNumber(left)} request${left === 1 ? "" : "s"}`
			: left
				? `${formatNumber(left)} of ${formatNumber(all)}`
				: "No requests match"
	}

	const pages = () => Math.max(1, Math.ceil(entries.length / PAGE_SIZE))

	const showPage = async (to: number, token = run, paged = false) => {
		page = Math.min(Math.max(1, to), pages())
		pager.setPages(pages())
		pager.setPage(page)

		const slice = entries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
		const key = slice.map((request) => request.userId).join()
		const cardFacts = await loadCardFacts(slice)

		if (token !== run || !list.isConnected) {
			return
		}

		shown = key
		list.replaceChildren(...slice.map((request) => makeCard(request, cardFacts)))

		// Paged from the pager below, so the new page starts at the top.
		const top = list.getBoundingClientRect().top
		const header = document.querySelector("#header")?.getBoundingClientRect().bottom ?? 0
		if (paged && top < header) {
			window.scrollBy(0, top - header - 12)
		}

		// The next page is ready by the time it's asked for.
		const next = entries.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
		if (next.length) {
			void loadCardFacts(next).catch(() => {})
		}
	}

	const build = async () => {
		const token = ++run
		const content = contentOf(bar)
		reset.hidden = isDefaultView(view)

		if (!content || !onRequestsTab()) {
			return
		}

		content.classList.add("btr-requests-filtered")
		content.append(list, pager)
		shown = null

		// As many places as Roblox's own first page fills.
		if (!list.querySelector(".btr-request-card:not(.btr-request-placeholder)")) {
			const listed = Number(
				/\d+/.exec(content.querySelector(".request-tab-header h2")?.textContent ?? "")?.[0],
			)
			const places = Number.isFinite(listed) && listed > 0 ? Math.min(listed, PAGE_SIZE) : PAGE_SIZE
			list.replaceChildren(...Array.from({ length: places }, placeholderCard))
			pager.setPages(1)
		}

		const version = requestsVersion()
		status.textContent = "Loading requests…"
		const requests = await loadAllRequests((count) => {
			if (token === run && count) {
				status.textContent = `Loading requests… ${formatNumber(count)}`
			}
		})

		if (token !== run) {
			return
		}

		// Ignore all emptied the list while it loaded.
		if (version !== requestsVersion()) {
			void build()
			return
		}

		if (!requests) {
			status.textContent = "Couldn't load your requests"
			showNative(content)
			return
		}

		const ids = requests.map((request) => request.userId)
		const needsDates = needsJoinDates(view)

		if (needsDates || view.verifiedOnly) {
			status.textContent = "Checking accounts…"
		}

		const [joined, verifiedNames] = await Promise.all([
			needsDates ? loadJoinDates(ids) : new Map<number, number>(),
			view.verifiedOnly ? loadNames(ids) : new Map<number, RequesterName>(),
		])

		if (token !== run) {
			return
		}

		const verified = new Set<number>()
		verifiedNames.forEach((name, userId) => name.verified && verified.add(userId))

		facts = { joined, verified }
		all = requests.length
		entries = viewRequests(requests, view, facts, Date.now())
		built = version
		updateStatus()

		if (!entries.length) {
			list.replaceChildren()
			pager.setPages(1)
			return
		}

		await showPage(1, token)
	}

	// A request arrived or stopped being pending, here or anywhere else.
	const refresh = async () => {
		if (!list.isConnected || built === -1) {
			return
		}

		if (built !== requestsVersion()) {
			void build()
			return
		}

		const token = run
		const requests = await loadAllRequests()

		if (token !== run || !requests) {
			return
		}

		const listed = new Set(entries.map((request) => request.userId))
		const arrived = requests.filter((request) => !listed.has(request.userId))

		if (arrived.length) {
			all = requests.length
			entries = viewRequests([...entries, ...arrived], view, facts, Date.now())
		}

		updateStatus()
		pager.setPages(pages())

		const key = entries
			.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
			.map((request) => request.userId)
			.join()

		if (key !== shown) {
			await showPage(page, token)
			return
		}

		// Answered elsewhere while on this page.
		list.querySelectorAll<HTMLElement>(".btr-request-card[data-user-id]").forEach((card) => {
			const how = requestEnd(Number(card.dataset["userId"]) as UserId)
			const buttons = card.querySelector(".avatar-card-btns")

			if (how && buttons?.querySelector("button")) {
				showEnd(buttons, how)
			}
		})
	}

	const apply = () => {
		entries = []
		built = -1
		void build()
	}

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
	const stopListening = onRequestsChanged(() => void refresh())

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
			built = -1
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
