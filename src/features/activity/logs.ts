import { thumbnails as thumbs, type ThumbRequest } from "@/api/cache"
import { burstLabel, namesLine, peopleLabel } from "@/features/activity/labels"
import { burstKey, firstEvent, groupBursts, itemEvents, type LogItem } from "@/features/activity/bursts"
import { html } from "@/dom/html"
import { clockFormat } from "@/util/clock"
import { getActivityEvents, getWatchChecks } from "@/features/activity/data"
import {
	displayNameOf,
	isGone,
	nameEvents,
	userNames,
	usernameOf,
	type UserNames,
} from "@/features/activity/users"
import { onList } from "@/features/activity/lists"
import {
	fieldOf,
	isCountChange,
	isNamedCount,
	isPeopleEvent,
	PEOPLE_KINDS,
	type ActivityEvent,
	type CountChangeEvent,
	type CountField,
	type Favorite,
	type PeopleEvent,
	type ProfileChangeEvent,
	type WornItems,
} from "@/features/activity/events"
import { assertNever } from "@/util/never"
import { DAY } from "@/util/time"
import { joinCounts } from "@/features/activity/countRows"
import { checkedLine, checkNowButton, startOfDay, PAGE_ROWS, dayHeading } from "@/features/activity/shared"
import { lineChart, type ChartPoint } from "@/features/activity/chart"
import { on } from "@/dom/events"
import { req, findAll, find } from "@/dom/query"
import { dateFormat } from "@/util/date"
import { formatNumber, must } from "@/util"
import { keptOf, savedOn } from "@/features/activity/keptView"
import type { KeptProfile } from "@/features/activity/state"
import type { UserId } from "@/api/ids"

export type LogThumb = "headshot" | "badge" | "place" | "asset" | "group"

const THUMBS: Record<LogThumb, Omit<ThumbRequest, "id">> = {
	headshot: { type: "AvatarHeadShot", size: "48x48", circular: true },
	badge: { type: "BadgeIcon", size: "150x150" },
	place: { type: "PlaceIcon", size: "50x50" },
	asset: { type: "Asset", size: "150x150" },
	group: { type: "GroupIcon", size: "150x150" },
}

/** Sets the picture as soon as it's ready, as one Roblox is still making can take seconds. */
export const fillThumb = (img: HTMLImageElement, kind: LogThumb, id: number): void => {
	const known = thumbs.peek({ ...THUMBS[kind], id })

	if (known) {
		img.src = known
		return
	}

	const { type, size, ...options } = THUMBS[kind]
	void thumbs.getMany(type, [id], size, { ...options, placeholders: kind === "group" }).then((urls) => {
		const url = urls.get(id)

		if (url) {
			img.src = url
		}
	})
}

export const fillFaces = (root: Element): void =>
	findAll(root, "img[data-user]").forEach((img) => fillThumb(img, "headshot", Number(img.dataset["user"])))

export const thumbnails = async (kind: LogThumb, ids: number[]) => {
	const { type, size, ...options } = THUMBS[kind]
	const urls = await thumbs.getMany(type, ids, size, options)
	return (id: number) => urls.get(id)
}

export interface LogState {
	group: string
	query?: string
	open?: Set<string>
}

interface LogOptions<E extends ActivityEvent> {
	panel: HTMLElement
	events: E[]
	/** [key, label] pairs, the first being everything. */
	groups: ReadonlyArray<readonly [string, string]>
	groupOf: (event: E) => string
	entry: (event: E) => HTMLElement
	/** Kept across rebuilds, so a live update stays on the chosen filter, search and open bursts. */
	state: LogState
	intro?: HTMLElement
	hideEmpty?: boolean
	onPage?: (entries: HTMLElement[]) => void
	/** The row a burst folds into, which toggles it. */
	burst?: (events: E[]) => HTMLElement
	search?: { placeholder: string; text: (event: E) => string }
}

interface Burst<E extends ActivityEvent> {
	key: string
	events: E[]
	summary: HTMLElement
	rows: HTMLElement
	entries: HTMLElement[] | null
	searchOpen: boolean
	matches: HTMLElement
}

const burstId = (events: ActivityEvent[]) => {
	const oldest = must(events.at(-1), "burst event")
	return `${oldest.kind}:${fieldOf(oldest) ?? ""}:${oldest.id ?? oldest.at}`
}

export const timeRange = (events: ActivityEvent[]) => {
	const times = events.map((event) => event.at)
	const from = dateFormat(new Date(Math.min(...times)), clockFormat())
	const to = dateFormat(new Date(Math.max(...times)), clockFormat())
	return from === to ? from : `${from} – ${to}`
}

/** The span it happened in when that is wide, or that it was only named later. */
export const timeNote = (event: ActivityEvent): string => {
	if (event.from === undefined) {
		return isPeopleEvent(event) && event.workedOut ? "worked out later" : ""
	}

	const days = (startOfDay(event.at) - startOfDay(event.from)) / DAY
	// A weekday alone is only clear within the week.
	const format = days < 0.5 ? clockFormat() : `${days < 6.5 ? "DDD" : "MMM D,"} ${clockFormat()}`
	const [from, to] = [event.from, event.at].map((at) => dateFormat(new Date(at), format))
	return `between ${from} and ${to}`
}

/** A hidden bio reads the same as none. */
export const bioChange = ({ before, after }: { before: string; after: string }): string =>
	!after ? "Bio cleared" : before ? "Bio changed" : "Bio added or shown"

export const chevron = () =>
	html`<span class="btr-burst-chevron" aria-hidden="true">
		<svg viewBox="0 0 24 24" width="16" height="16">
			<path
				d="M6 9l6 6 6-6"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		</svg>
	</span>`

const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)

const searchBox = (placeholder: string, value: string, onInput: (value: string) => void) => {
	const box = html`<label class="btr-log-search">
		<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
			<path
				d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
			/>
		</svg>
		<input type="search" placeholder="${placeholder}" spellcheck="false" autocomplete="off" />
		<button type="button" class="btr-log-search-clear" aria-label="Clear search" title="Clear search">
			<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
				<path
					d="M6 6l12 12M18 6L6 18"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
				/>
			</svg>
		</button>
	</label>`

	const input = req(box, "input")
	const clear = req(box, "button.btr-log-search-clear")
	input.value = value
	clear.hidden = !value

	on(input, "input", () => {
		clear.hidden = !input.value
		onInput(input.value)
	})
	on(clear, "click", (ev: Event) => {
		ev.preventDefault()
		input.value = ""
		clear.hidden = true
		onInput("")
		input.focus()
	})

	return box
}

/** Filters only show and hide what is built, so switching never reloads or redraws it. */
export const buildLog = <E extends ActivityEvent>(options: LogOptions<E>) => {
	const { panel, events, groups, groupOf, entry, state } = options
	const allGroup = groups[0]?.[0]
	const items: LogItem<E>[] = options.burst
		? groupBursts(events, { keyOf: burstKey, dayOf: startOfDay })
		: events.map((event) => ({ burst: false, event }))
	const toolbar = html`<div class="btr-friendlog-filters" role="group" aria-label="Show"></div>`
	const list = html`<div class="btr-log"></div>`
	const empty = html`<p class="btr-activity-empty" hidden>Nothing here yet.</p>`
	const more = html<HTMLButtonElement>`<button type="button" class="btr-activity-more">Show more</button>`
	const chips: HTMLElement[] = []
	const children: Array<{ element: HTMLElement; item?: LogItem<E> }> = []
	const bursts: Burst<E>[] = []
	const texts = new Map<E, string>()
	const open = (state.open ??= new Set())
	let words: string[] = []
	let built = 0
	let lastDay = -1

	const found = (event: E) => {
		if (!words.length || !options.search) {
			return true
		}

		let text = texts.get(event)

		if (text === undefined) {
			text = options.search.text(event).toLowerCase()
			texts.set(event, text)
		}

		return words.every((word) => text.includes(word))
	}

	const shows = (event: E) => (state.group === allGroup || groupOf(event) === state.group) && found(event)
	const visible = (item: LogItem<E>) => itemEvents(item).some(shows)

	const fill = (burst: Burst<E>) => {
		if (!burst.entries) {
			burst.entries = burst.events.map(entry)
			burst.rows.append(...burst.entries)
			options.onPage?.(burst.entries)
		}

		return burst.entries
	}

	const showBurst = (burst: Burst<E>) => {
		const matched = words.length ? burst.events.filter(found).length : 0
		burst.matches.hidden = !matched
		burst.matches.textContent = `${matched.toLocaleString("en-US")} ${matched === 1 ? "match" : "matches"}`

		const isOpen = words.length ? burst.searchOpen && matched > 0 : open.has(burst.key)
		burst.rows.hidden = !isOpen
		burst.summary.setAttribute("aria-expanded", String(isOpen))

		if (isOpen) {
			fill(burst).forEach((row, i) => {
				const event = burst.events[i]
				row.hidden = !event || !found(event)
			})
		}
	}

	const makeBurst = (events: E[]) => {
		const burst: Burst<E> = {
			key: burstId(events),
			events,
			summary: must(options.burst, "burst summary")(events),
			rows: html`<div class="btr-burst-rows" hidden></div>`,
			entries: null,
			searchOpen: true,
			matches: html`<span class="btr-burst-matches" hidden></span>`,
		}

		burst.summary.querySelector(".btr-burst-chevron")?.before(burst.matches)

		on(burst.summary, "click", () => {
			if (words.length) {
				burst.searchOpen = !burst.searchOpen
			} else if (!open.delete(burst.key)) {
				open.add(burst.key)
			}

			showBurst(burst)
		})

		bursts.push(burst)
		return burst
	}

	const appendPage = () => {
		const page = items.slice(built, built + PAGE_ROWS)
		const entries: HTMLElement[] = []

		for (const item of page) {
			const first = firstEvent(item)
			const day = startOfDay(first.at)

			if (day !== lastDay) {
				lastDay = day
				const heading = dayHeading(day)
				children.push({ element: heading })
				list.append(heading)
			}

			let element: HTMLElement

			if (item.burst) {
				const burst = makeBurst(item.events)
				element = html`<div class="btr-burst"></div>`
				element.append(burst.summary, burst.rows)
				entries.push(burst.summary)
				showBurst(burst)
			} else {
				element = entry(item.event)
				entries.push(element)
			}

			element.dataset["group"] = groupOf(first)
			children.push({ element, item })
			list.append(element)
		}

		built += page.length
		options.onPage?.(entries)
	}

	// Keeps loading until a page shows something, so a filter or search never stops at an empty page.
	const appendShown = () => {
		const from = built

		do {
			appendPage()
		} while (built < items.length && !items.slice(from, built).some(visible))
	}

	const apply = () => {
		if (built < items.length && !items.slice(0, built).some(visible)) {
			appendShown()
		}

		let heading: HTMLElement | null = null
		let headingShown = false
		let anyShown = false

		for (const { element, item } of children) {
			if (!item) {
				if (heading) {
					heading.hidden = !headingShown
				}
				heading = element
				headingShown = false
			} else {
				element.hidden = !visible(item)
				headingShown ||= !element.hidden
				anyShown ||= !element.hidden
			}
		}

		if (heading) {
			heading.hidden = !headingShown
		}

		bursts.forEach(showBurst)

		for (const chip of chips) {
			const group = chip.dataset["group"]
			const count = events.filter(
				(event) => (group === allGroup || groupOf(event) === group) && found(event),
			).length

			chip.setAttribute("aria-pressed", String(group === state.group))
			req(chip, "span").textContent = count.toLocaleString("en-US")
		}

		const left = items.slice(built).reduce((sum, item) => sum + itemEvents(item).filter(shows).length, 0)
		empty.hidden = anyShown
		empty.textContent = words.length ? "No matches." : "Nothing here yet."
		more.hidden = !left
		more.textContent = `Show more (${left})`
	}

	const setQuery = (query: string) => {
		state.query = query
		words = wordsOf(query)

		for (const burst of bursts) {
			burst.searchOpen = true
		}

		apply()
	}

	for (const [group, label] of groups) {
		const count =
			group === allGroup ? events.length : events.filter((event) => groupOf(event) === group).length

		if (options.hideEmpty && group !== allGroup && !count) {
			continue
		}

		const chip = html`<button type="button" class="btr-friendlog-filter" data-group="${group}">
			${label} <span>${count}</span>
		</button>`

		on(chip, "click", () => {
			state.group = group
			apply()
		})

		chips.push(chip)
		toolbar.append(chip)
	}

	if (options.search) {
		toolbar.append(searchBox(options.search.placeholder, state.query ?? "", setQuery))
		words = wordsOf(state.query ?? "")
	}

	on(more, "click", () => {
		appendShown()
		apply()
	})

	appendPage()
	apply()
	panel.replaceChildren(toolbar, ...(options.intro ? [options.intro] : []), list, empty, more)
}

const PEOPLE_GROUPS = [
	["all", "All"],
	["friends", "Friends"],
	["followers", "Followers"],
	["following", "Following"],
	["requests", "Requests"],
] as const

const peopleGroup = (event: PeopleEvent) => {
	switch (event.kind) {
		case "friendAdded":
		case "friendRemoved":
		case "friendHidden":
		case "friendShown":
			return "friends"
		case "followerAdded":
		case "followerRemoved":
			return "followers"
		case "followingAdded":
		case "followingRemoved":
			return "following"
		case "requestReceived":
		case "requestSent":
		case "requestDeclined":
			return "requests"
		default:
			return assertNever(event.kind, "people event")
	}
}

/** Names for people logged without them, looked up as the log shows. */
interface LogNames {
	found: UserNames
	done: boolean
	/** Rows to fill in once they're found. */
	waiting: Array<() => void>
}

const personName = (event: PeopleEvent, names: LogNames) =>
	event.displayName || event.name || (names.done ? displayNameOf(names.found, event.otherId) : "")

const whenNamed = (events: PeopleEvent[], names: LogNames, paint: () => void) => {
	paint()

	if (!names.done && events.some((event) => !event.name)) {
		names.waiting.push(paint)
	}
}

export const STACK_SIZE = 5

export const burstStack = (images: HTMLElement[]) => {
	const stack = html`<span class="btr-burst-stack" aria-hidden="true"></span>`
	stack.append(...images.slice(0, STACK_SIZE))
	return stack
}

export const faceStack = (events: PeopleEvent[]) =>
	burstStack(
		[...new Set(events.map((event) => event.otherId))].map(
			(id) => html`<img class="btr-friendlog-avatar" alt="" data-user="${id}" />`,
		),
	)

const friendBurst = (events: PeopleEvent[], isOwn: boolean, names: LogNames) => {
	const first = must(events[0], "burst event")
	const summary = html`<button
		type="button"
		class="btr-friendlog-row btr-burst-summary"
		data-kind="${first.kind}"
		aria-expanded="false"
	>
		<span class="btr-friendlog-names">
			<span class="btr-friendlog-name">${burstLabel(first, events.length, isOwn)}</span>
			<span class="btr-friendlog-username"></span>
		</span>
		<span class="btr-friendlog-time btr-burst-time">${timeRange(events)}</span>
	</button>`

	const firstTwo = events.slice(0, 2)
	const line = req(summary, ".btr-friendlog-username")

	whenNamed(firstTwo, names, () => {
		const shown = firstTwo.map((event) => personName(event, names))
		line.textContent = shown.every(Boolean) ? namesLine(shown, events.length) : ""
	})

	summary.prepend(faceStack(events))
	summary.append(chevron())
	return summary
}

const loadFaces = (entries: HTMLElement[]) => entries.forEach(fillFaces)

const friendEntry = (event: PeopleEvent, isOwn: boolean, names: LogNames) => {
	const row = html`<a
		class="btr-friendlog-row"
		href="/users/${event.otherId}/profile"
		data-kind="${event.kind}"
	>
		<img class="btr-friendlog-avatar" alt="" data-user="${event.otherId}" />
		<span class="btr-friendlog-names">
			<span class="btr-friendlog-name"></span>
			<span class="btr-friendlog-username"></span>
		</span>
		<span class="btr-friendlog-kind">${peopleLabel(event, isOwn)}</span>
		<span class="btr-friendlog-time">${dateFormat(new Date(event.at), clockFormat())}</span>
	</a>`

	// Found by comparing lists, so it happened some time before this.
	if (!event.exact) {
		req(row, ".btr-friendlog-time").title = event.workedOut
			? "The count changed at this time"
			: "Noticed at this time"
	}

	whenNamed([event], names, () => {
		req(row, ".btr-friendlog-name").textContent = personName(event, names)
		req(row, ".btr-friendlog-username").textContent = [
			event.name ? `@${event.name}` : "",
			timeNote(event),
		]
			.filter(Boolean)
			.join(" · ")

		if (event.gone || isGone(names.found, event.otherId)) {
			row.removeAttribute("href")
		}
	})

	return row
}

/** Each change holds until the next. The first change's before value starts the line. */
const countPoints = (changes: CountChangeEvent[]): ChartPoint[] => {
	const oldest = changes.toReversed()
	const first = oldest[0]

	if (!first) {
		return []
	}

	return [
		{ at: first.at - 1, value: first.before },
		...oldest.map((change) => ({ at: change.at, value: change.after })),
	].filter((point) => Number.isFinite(point.value))
}

const countCharts = (changes: CountChangeEvent[]) => {
	const friends = countPoints(changes.filter((change) => change.field === "friends"))
	const followers = countPoints(changes.filter((change) => change.field === "followers"))
	const followings = countPoints(changes.filter((change) => change.field === "followings"))

	if (!friends.length && !followers.length && !followings.length) {
		return null
	}

	const charts = html`<div class="btr-track-charts btr-people-charts"></div>`
	const now = Date.now()

	if (friends.length) {
		charts.append(lineChart("Friends", friends, { step: true, until: now, daily: "gain" }))
	}

	if (followers.length) {
		charts.append(lineChart("Followers", followers, { step: true, until: now, daily: "gain" }))
	}

	if (followings.length) {
		charts.append(lineChart("Following", followings, { step: true, until: now, daily: "gain" }))
	}

	return charts
}

const friendRow = (id: UserId) =>
	html`<a class="btr-friendlog-row" href="/users/${id}/profile">
		<img class="btr-friendlog-avatar" alt="" data-user="${id}" />
		<span class="btr-friendlog-names">
			<span class="btr-friendlog-name"></span>
			<span class="btr-friendlog-username"></span>
		</span>
	</a>`

/** The whole friend list as last saved, drawn when opened as it can be long. */
const savedFriends = (kept: KeptProfile | null, open: boolean): HTMLElement | null => {
	const saved = kept?.friends

	if (!saved?.ids.length) {
		return null
	}

	const section = html<HTMLDetailsElement>`<details class="btr-kept-friends">
		<summary class="btr-track-checked">
			Friend list saved ${savedOn(saved.at)}: ${formatNumber(saved.ids.length)}
			${saved.ids.length === 1 ? "friend" : "friends"}
		</summary>
		<div class="btr-kept-friends-list"></div>
	</details>`
	const list = req(section, ".btr-kept-friends-list")
	req(section, "summary").append(chevron())
	section.open = open

	on(section, "toggle", () => {
		if (list.childElementCount) {
			return
		}

		const rows = saved.ids.map(friendRow)
		list.append(...rows)
		fillFaces(list)

		void userNames(saved.ids).then((names) => {
			saved.ids.forEach((id, index) => {
				const row = rows[index]

				if (!row) {
					return
				}

				req(row, ".btr-friendlog-name").textContent = displayNameOf(names, id)
				req(row, ".btr-friendlog-username").textContent = usernameOf(names, id)

				if (isGone(names, id)) {
					row.removeAttribute("href")
				}
			})
		})
	})

	return section
}

export const renderFriends = async (
	panel: HTMLElement,
	userId: UserId,
	isOwn: boolean,
	state: LogState,
	openSaved = false,
) => {
	const [events, counts, checks, kept] = await Promise.all([
		getActivityEvents(userId, PEOPLE_KINDS).then((list) => list ?? []),
		getActivityEvents(userId, ["profileChanged"]).then((list) => (list ?? []).filter(isCountChange)),
		getWatchChecks(userId),
		isOwn ? null : keptOf(userId),
	])

	// The user's own friends come in live, so only their followers are checked.
	const checked = checkedLine(
		isOwn
			? [["followers", checks?.follows]]
			: [
					["friends", checks?.friends],
					["followers", checks?.follows],
				],
		checks?.failedAt,
	)
	const intro = html`<div class="btr-people-intro"></div>`

	if (isOwn || onList("watched", userId)) {
		intro.append(html`<p class="btr-track-checked">${checked ?? "Not checked yet"}</p>`)
		must(intro.lastElementChild, "intro").append(
			checkNowButton(
				{ kind: "user", id: userId },
				() => void renderFriends(panel, userId, isOwn, state, openSaved),
			),
		)
	} else if (checked) {
		intro.append(html`<p class="btr-track-checked">${checked}</p>`)
	}

	const saved = savedFriends(kept, openSaved)

	if (saved) {
		intro.append(saved)
	}

	const charts = countCharts(counts)

	if (charts) {
		intro.append(charts)
	}

	if (!events.length) {
		panel.replaceChildren(
			html`<p class="btr-activity-empty">
				${
					isOwn
						? "No changes yet. Friends you add or lose from now on show up here."
						: "No changes to their friends recorded yet."
				}
			</p>`,
		)
		panel.prepend(intro)
		return
	}

	const names: LogNames = { found: new Map(), done: false, waiting: [] }

	buildLog({
		panel,
		events,
		groups: PEOPLE_GROUPS,
		hideEmpty: true,
		intro,
		groupOf: peopleGroup,
		entry: (event) => friendEntry(event, isOwn, names),
		burst: (run) => friendBurst(run, isOwn, names),
		search: {
			placeholder: "Search names",
			text: (event) =>
				`${event.displayName ?? ""} ${event.name ?? ""} @${event.name ?? ""} ${event.otherId}`,
		},
		state,
		onPage: loadFaces,
	})

	void nameEvents(events).then((found) => {
		names.found = found
		names.done = true
		names.waiting.splice(0).forEach((paint) => paint())
	})
}

const COUNT_NAMES: Record<CountField, string> = {
	friends: "Friends",
	followers: "Followers",
	followings: "Following",
}

const ICONS = {
	names: "M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16v4z",
	bio: "M5 7h14M5 12h14M5 17h9",
	avatar: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c0-4 4-6 8-6s8 2 8 6",
	joined: "M12 5v14M5 12h14",
	left: "M5 12h14",
	account: "M12 7v6M12 17h.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
	badges: "M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z",
	favorites: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
	friends:
		"M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 15c2 .6 3 2.4 3 5",
	followers:
		"M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 15c2 .6 3 2.4 3 5",
	updates: "M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4",
	shouts: "M4 10v4h3l5 4V6L7 10H4zM16 9a4 4 0 0 1 0 6",
	games: "M6 9h12a3 3 0 0 1 3 3v2a3 3 0 0 1-5 2l-1-1H9l-1 1a3 3 0 0 1-5-2v-2a3 3 0 0 1 3-3zM8 11v3M6.5 12.5h3",
	communities: "M4 21V9l8-5 8 5v12M9 21v-6h6v6M4 21h16",
} as const satisfies Record<string, string>

type IconName = keyof typeof ICONS

const CHANGE_GROUPS = [
	["all", "All"],
	["names", "Names"],
	["bio", "Bio"],
	["avatar", "Avatar"],
	["communities", "Communities"],
	["badges", "Badges"],
	["favorites", "Favorites"],
	["friends", "Friends"],
	["followers", "Followers"],
	["account", "Account"],
] as const

type ChangeGroup = Exclude<(typeof CHANGE_GROUPS)[number][0], "all">

const groupOf = (event: ProfileChangeEvent): ChangeGroup => {
	switch (event.field) {
		case "name":
		case "displayName":
			return "names"
		case "description":
			return "bio"
		case "avatar":
			return "avatar"
		case "groupJoined":
		case "groupLeft":
		case "groupRole":
			return "communities"
		case "badge":
			return "badges"
		case "favoriteAdded":
		case "favoriteRemoved":
			return "favorites"
		case "friends":
		case "friendsHidden":
			return "friends"
		case "followers":
		case "followings":
			return "followers"
		case "isBanned":
		case "other":
			return "account"
		default:
			return assertNever(event, "profile change")
	}
}

export const icon = (name: IconName) =>
	html`<span class="btr-change-icon" data-icon="${name}" aria-hidden="true">
		<svg viewBox="0 0 24 24" width="16" height="16">
			<path
				d="${ICONS[name]}"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		</svg>
	</span>`

export const swap = (before: string, after: string) => {
	const line = html`<div class="btr-change-swap">
		<span class="btr-change-old"></span>
		<span aria-label="changed to">→</span>
		<span class="btr-change-new"></span>
	</div>`

	req(line, ".btr-change-old").textContent = before
	req(line, ".btr-change-new").textContent = after
	return line
}

const changeIcon = (event: ProfileChangeEvent): IconName =>
	event.field === "groupJoined" ? "joined" : event.field === "groupLeft" ? "left" : groupOf(event)

type ChangeThumb = ["badge" | "place" | "asset", number]

const favoriteThumb = (favorite: Favorite): ChangeThumb | null =>
	favorite.kind === "item" ? ["asset", favorite.id] : favorite.placeId ? ["place", favorite.placeId] : null

const changeThumb = (event: ProfileChangeEvent): ChangeThumb | null => {
	switch (event.field) {
		case "badge":
			return ["badge", event.after.id]
		case "favoriteAdded":
			return favoriteThumb(event.after)
		case "favoriteRemoved":
			return favoriteThumb(event.before)
		default:
			return null
	}
}

const changeName = (event: ProfileChangeEvent): string | undefined => {
	switch (event.field) {
		case "groupLeft":
		case "favoriteRemoved":
			return event.before.name
		case "groupJoined":
		case "groupRole":
		case "badge":
		case "favoriteAdded":
			return event.after.name
		default:
			return undefined
	}
}

const changeBurst = (events: ProfileChangeEvent[]) => {
	const first = must(events[0], "burst event")
	const summary = html`<button type="button" class="btr-change btr-burst-summary" aria-expanded="false">
		<span class="btr-change-body">
			<span class="btr-change-title">${burstLabel(first, events.length, true)}</span>
			<span class="btr-change-sub"></span>
		</span>
		<span class="btr-change-time">${timeRange(events)}</span>
	</button>`

	const names = events.map(changeName).filter((name): name is string => !!name)
	req(summary, ".btr-change-sub").textContent = names.length
		? namesLine(names.slice(0, 2), events.length)
		: ""

	const images: HTMLElement[] = []

	for (const event of events) {
		const thumb = changeThumb(event)

		if (thumb) {
			const img = html`<img class="btr-change-badge" alt="" />`
			img.dataset[thumb[0]] = String(thumb[1])
			img.classList.toggle("btr-change-thumb", thumb[0] !== "badge")
			images.push(img)
		} else if (event.field === "avatar") {
			images.push(html`<img class="btr-change-badge" alt="" src="${event.after}" />`)
		}

		if (images.length >= STACK_SIZE) {
			break
		}
	}

	summary.prepend(images.length ? burstStack(images) : icon(changeIcon(first)))
	summary.append(chevron())
	return summary
}

const wornLines = (body: HTMLElement, items: WornItems) => {
	for (const [label, list] of [
		["Put on", items.added],
		["Took off", items.removed],
	] as const) {
		if (!list.length) {
			continue
		}

		const line = html`<div class="btr-change-sub"></div>`
		line.append(`${label} `)

		list.forEach((piece, i) => {
			if (i > 0) {
				line.append(", ")
			}

			line.append(html`<a href="/catalog/${piece.id}">${piece.name}</a>`)
		})

		body.append(line)
	}
}

const changeEntry = (event: ProfileChangeEvent) => {
	const iconName = changeIcon(event)

	const item = html`<div class="btr-change" data-icon="${iconName}">
		<div class="btr-change-body">
			<div class="btr-change-title"></div>
		</div>
		<span class="btr-change-time">${dateFormat(new Date(event.at), clockFormat())}</span>
	</div>`

	item.prepend(icon(iconName))

	const title = req(item, ".btr-change-title")
	const body = req(item, ".btr-change-body")

	switch (event.field) {
		case "name":
			title.textContent = "Username changed"
			body.append(swap(`@${event.before}`, `@${event.after}`))
			break
		case "displayName":
			title.textContent = "Display name changed"
			body.append(swap(event.before, event.after))
			break
		case "description": {
			title.textContent = bioChange(event)

			const details = html`<details class="btr-change-details">
				<summary>Compare</summary>
				<div class="btr-change-before"></div>
				<div class="btr-change-after"></div>
			</details>`

			req(details, ".btr-change-before").textContent = event.before || "(empty)"
			req(details, ".btr-change-after").textContent = event.after || "(empty)"
			body.append(details)
			break
		}
		case "avatar": {
			title.textContent = "Avatar changed"

			const images = html`<div class="btr-change-avatars">
				<figure>
					<img alt="" src="${event.before}" />
					<figcaption>Before</figcaption>
				</figure>
				<span aria-hidden="true">→</span>
				<figure>
					<img alt="" src="${event.after}" />
					<figcaption>After</figcaption>
				</figure>
			</div>`

			// Roblox keeps these images for 30 days.
			for (const img of findAll(images, "img")) {
				on(img, "error", () => img.closest("figure")?.classList.add("btr-change-expired"))
			}

			body.append(images)

			if (event.items) {
				wornLines(body, event.items)
			}

			break
		}
		case "groupJoined":
		case "groupLeft": {
			const { id, name } = event.field === "groupJoined" ? event.after : event.before

			title.append(
				// Leaving and being removed look the same.
				event.field === "groupJoined" ? "Joined " : "No longer in ",
				html`<a href="/communities/${id}">${name}</a>`,
			)
			break
		}
		case "badge": {
			const badge = event.after

			title.append("Earned ", html`<a href="/badges/${badge.id}">${badge.name}</a>`)

			if (badge.placeId) {
				const game = html`<div class="btr-change-sub"></div>`
				game.append("in ")
				game.append(html`<a href="/games/${badge.placeId}">${badge.gameName || "an experience"}</a>`)
				body.append(game)
			}

			item.dataset["badge"] = String(badge.id)
			break
		}
		case "favoriteAdded":
		case "favoriteRemoved": {
			const favorite = event.field === "favoriteAdded" ? event.after : event.before
			const href =
				favorite.kind === "game"
					? favorite.placeId
						? `/games/${favorite.placeId}`
						: null
					: `/catalog/${favorite.id}`

			title.append(
				event.field === "favoriteAdded" ? "Favorited " : "Unfavorited ",
				href ? html`<a href="${href}">${favorite.name}</a>` : favorite.name,
			)

			if (favorite.kind === "game" && favorite.placeId) {
				item.dataset["place"] = String(favorite.placeId)
			} else if (favorite.kind === "item") {
				item.dataset["asset"] = String(favorite.id)
			}

			break
		}
		case "friends":
		case "followers":
		case "followings": {
			const { before, after } = event
			const change = after - before

			title.textContent = `${COUNT_NAMES[event.field]} ${before.toLocaleString("en-US")} → ${after.toLocaleString("en-US")}`
			body.append(html`<div class="btr-change-sub">${change > 0 ? `+${change}` : String(change)}</div>`)
			break
		}
		case "groupRole": {
			const { before, after } = event

			title.append(
				after.rank > before.rank ? "Promoted in " : "Demoted in ",
				html`<a href="/communities/${after.id}">${after.name}</a>`,
			)
			body.append(swap(before.role, after.role))
			break
		}
		case "isBanned":
			title.textContent = event.after ? "Account banned" : "Account unbanned"
			break
		case "friendsHidden":
			title.textContent = event.after ? "Hid their friend list" : "Showed their friend list again"
			break
		case "other":
			title.textContent = `${event.storedField} changed`
			break
		default:
			assertNever(event, "profile change")
	}

	const note = timeNote(event)

	if (note) {
		body.append(html`<div class="btr-change-sub">${note}</div>`)
	}

	return item
}

export const renderChanges = async (panel: HTMLElement, userId: UserId, state: LogState) => {
	const [events, checks] = await Promise.all([
		getActivityEvents(userId, ["profileChanged"]).then((list) =>
			joinCounts(
				(list ?? []).filter((event) => !isNamedCount(event)),
				startOfDay,
			),
		),
		getWatchChecks(userId),
	])
	const checked = checkedLine(
		[
			["profile", checks?.profile],
			["badges", checks?.badges],
			["favorites", checks?.favorites],
		],
		checks?.failedAt,
	)

	const rerender = () => void renderChanges(panel, userId, state)
	const checkNow = () =>
		onList("watched", userId) ? [checkNowButton({ kind: "user", id: userId }, rerender)] : []

	if (!events.length) {
		const line = html`<p class="btr-track-checked">${checked ?? "Not checked yet"}</p>`
		line.append(...checkNow())

		panel.replaceChildren(
			html`<p class="btr-activity-empty">
				No changes yet. Their names, bio, avatar, communities and badges are checked every few hours.
			</p>`,
			line,
		)
		return
	}

	const note = html`<p class="btr-change-note">
		Profiles are checked every few hours, so most changes happened some time before the time shown. Badges
		show when they were earned.${checked ? ` ${checked}.` : ""}
	</p>`
	note.append(...checkNow())

	// Searching reads the built row's text, and the row is kept for when it is shown.
	const made = new Map<ProfileChangeEvent, HTMLElement>()
	const entryOf = (event: ProfileChangeEvent) => {
		let item = made.get(event)

		if (!item) {
			item = changeEntry(event)
			made.set(event, item)
		}

		return item
	}

	buildLog({
		panel,
		events,
		groups: CHANGE_GROUPS,
		groupOf,
		entry: (event) => entryOf(event),
		burst: changeBurst,
		search: {
			placeholder: "Search changes",
			text: (event) =>
				find(entryOf(event), ".btr-change-body")?.textContent?.replace(/\s+/g, " ") ?? "",
		},
		state,
		hideEmpty: true,
		intro: note,
		onPage: async (entries) => {
			for (const kind of ["place", "asset", "badge"] as const) {
				const rows = entries.filter((item) => item.dataset[kind])
				const stacked: HTMLImageElement[] = []
				entries.forEach((item) =>
					findAll(item, `.btr-burst-stack img[data-${kind}]`).forEach((img) => stacked.push(img)),
				)

				const urlOf = await thumbnails(kind, [
					...rows.map((item) => Number(item.dataset[kind])),
					...stacked.map((img) => Number(img.dataset[kind])),
				])

				for (const item of rows) {
					const url = urlOf(Number(item.dataset[kind]))

					if (url) {
						const img = html`<img class="btr-change-badge" alt="" src="${url}" />`
						img.classList.toggle("btr-change-thumb", kind !== "badge")
						find(item, ".btr-change-icon")?.replaceWith(img)
					}
				}

				for (const img of stacked) {
					const url = urlOf(Number(img.dataset[kind]))
					if (url) {
						img.src = url
					}
				}
			}
		},
	})
}
