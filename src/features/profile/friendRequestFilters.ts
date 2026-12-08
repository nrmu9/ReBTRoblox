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

const PAGE_SIZE = 36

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
	const chip = req<HTMLButtonElement>(holder, "button")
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
			find<HTMLElement>(menu, "[aria-checked=true]")?.focus()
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

const makeCard = (request: FriendRequest, name: RequesterName | undefined, image: string | undefined) => {
	const profile = `/users/${request.userId}/profile`
	const card = html`<li class="list-item avatar-card btr-request-card">
		<div class="avatar-card-container">
			<div class="avatar-card-content">
				<div class="avatar avatar-card-fullbody">
					<a href="${profile}" class="avatar-card-link">
						<span class="thumbnail-2d-container avatar-card-image"></span>
					</a>
				</div>
				<div class="avatar-card-caption">
					<span>
						<div class="avatar-name-container">
							<a href="${profile}" class="text-overflow avatar-name"
								>${name?.displayName ?? "Unavailable"}</a
							>
						</div>
						<div class="avatar-card-label">@${name?.name ?? "Unavailable"}</div>
					</span>
				</div>
			</div>
			<div class="avatar-card-btns">
				<button type="button" class="ignore-friend btn-secondary-md btn-min-width">Ignore</button>
				<button type="button" class="accept-friend btn-cta-md btn-min-width">Accept</button>
			</div>
		</div>
	</li>`

	card.dataset["userId"] = String(request.userId)

	// Roblox's own cards show its broken picture for a user it won't draw.
	const picture = req(card, ".avatar-card-image")

	if (image) {
		picture.append(html`<img src="${image}" alt="" />`)
	} else {
		picture.classList.add("icon-broken")
	}

	if (name?.verified) {
		req(card, ".avatar-name-container").append(
			html`<img class="verified-badge-friends-img" src="${VERIFIED_BADGE}" alt="Verified badge" />`,
		)
	}

	if (request.mutuals > 0) {
		req(card, ".avatar-card-caption").append(
			html`<div class="avatar-card-footer avatar-card-label">
				<span class="mutual-friends-tooltip-label">${mutualText(request.mutuals)}</span>
			</div>`,
		)
	}

	labelRequestCard(card, request)

	const buttons = req(card, ".avatar-card-btns")
	const answer = async (accept: boolean) => {
		buttons.querySelectorAll("button").forEach((button) => (button.disabled = true))
		find(buttons, ":scope > .btr-request-answered")?.remove()

		if (await answerRequest(request.userId, accept)) {
			buttons.replaceChildren(
				html`<span class="text-label btr-request-answered">${accept ? "Accepted" : "Ignored"}</span>`,
			)
		} else {
			buttons.querySelectorAll("button").forEach((button) => (button.disabled = false))
			buttons.prepend(html`<span class="text-error btr-request-answered">Something went wrong</span>`)
		}
	}

	on(req(buttons, ".ignore-friend"), "click", () => answer(false))
	on(req(buttons, ".accept-friend"), "click", () => answer(true))

	return card
}

const contentOf = (bar: Element) => bar.closest(".friends-content")

const showNative = (content: Element | null) => {
	content?.classList.remove("btr-requests-filtered")
	content
		?.querySelectorAll(".btr-request-results, .btr-request-more")
		.forEach((element) => element.remove())
}

const attach = (header: Element, signal: AbortSignal) => {
	if (header.parentElement?.querySelector(".btr-request-filters")) {
		return
	}

	const bar = html`<div class="btr-request-filters">
		<div class="btr-request-chips"></div>
		<span class="btr-request-status text-body-medium content-muted" role="status"></span>
	</div>`
	const status = req(bar, ".btr-request-status")
	let run = 0
	let matches: FriendRequest[] = []
	let shown = 0

	const showMore = async (list: Element, more: HTMLButtonElement, token: number) => {
		const page = matches.slice(shown, shown + PAGE_SIZE)
		shown += page.length
		more.disabled = true

		const ids = page.map((request) => request.userId)
		const [images, names] = await Promise.all([getHeadshots(ids, "150x150"), loadNames(ids)])

		if (token !== run || !list.isConnected) {
			return
		}

		for (const request of page) {
			list.append(makeCard(request, names.get(request.userId), images.get(request.userId)))
		}

		more.disabled = false
		more.hidden = shown >= matches.length
	}

	const apply = async () => {
		const token = ++run
		const content = contentOf(bar)
		showNative(content)
		reset.hidden = isDefaultView(view)

		if (isDefaultView(view) || !content) {
			status.textContent = ""
			return
		}

		status.textContent = "Loading requests…"
		const requests = await loadAllRequests((count) => {
			if (token === run && count) {
				status.textContent = `Loading requests… ${formatNumber(count)}`
			}
		})

		if (token !== run) {
			return
		}

		if (!requests) {
			status.textContent = "Couldn't load your requests"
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

		matches = viewRequests(requests, view, { joined, verified }, Date.now())
		shown = 0
		status.textContent = matches.length
			? `${formatNumber(matches.length)} of ${formatNumber(requests.length)}`
			: "No requests match"

		content.classList.add("btr-requests-filtered")
		const list = html`<ul class="hlist avatar-cards btr-request-results"></ul>`
		const more = html<HTMLButtonElement>`<button
			type="button"
			class="btn-control-md btr-request-more"
			hidden
		>
			Show more
		</button>`
		on(more, "click", () => showMore(list, more, token))
		content.append(list, more)

		if (matches.length) {
			await showMore(list, more, token)
		}
	}

	const chips = [
		dropdownChip(
			SORTS,
			() => view.sort,
			(sort) => {
				view = { ...view, sort }
				void apply()
			},
		),
		dropdownChip(
			ORIGINS,
			() => view.origin,
			(origin) => {
				view = { ...view, origin }
				void apply()
			},
		),
		dropdownChip(
			AGES,
			() => view.accountDays,
			(accountDays) => {
				view = { ...view, accountDays }
				void apply()
			},
		),
		toggleChip(
			"Mutual friends",
			() => view.withMutuals,
			() => {
				view = { ...view, withMutuals: !view.withMutuals }
				void apply()
			},
		),
		toggleChip(
			"Verified",
			() => view.verifiedOnly,
			() => {
				view = { ...view, verifiedOnly: !view.verifiedOnly }
				void apply()
			},
		),
	]

	const reset = html<HTMLButtonElement>`<button type="button" class="btr-request-reset text-label-medium">
		Reset
	</button>`
	on(reset, "click", () => {
		view = { ...DEFAULT_VIEW }
		chips.forEach((chip) => chip.update())
		void apply()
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

	const cleanup = () => {
		run++
		closeMenus()
		document.removeEventListener("pointerdown", outside, true)
		window.removeEventListener("hashchange", switchTab)
	}

	// The tabs share one section, so the filtered list must not stay for another tab.
	const switchTab = () => {
		if (!bar.isConnected) {
			cleanup()
		} else if (!location.hash.includes("friend-requests")) {
			run++
			showNative(contentOf(bar))
		} else if (!isDefaultView(view)) {
			void apply()
		}
	}

	window.addEventListener("hashchange", switchTab, { signal })
	signal.addEventListener("abort", () => {
		showNative(contentOf(bar))
		bar.remove()
		cleanup()
	})

	if (!isDefaultView(view)) {
		void apply()
	}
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
