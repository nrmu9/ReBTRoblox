import { toGroupId, toUniverseId, toUserId, type UserId } from "@/api/ids"
import { games as gameDetails, groups as groupCache } from "@/api/cache"
import { emit, listen } from "@/dom/btrEvents"
import { storage, type ActivityProgress } from "@/platform/extensionStorage"
import { BATCH, chunks } from "@/api/helpers"
import { delay, formatNumber, must } from "@/util"
import {
	displayNameOf,
	nameEvents,
	profileLink,
	userNames,
	usernameOf,
	type UserNames,
} from "@/features/activity/users"
import { listIds, onList, watchedIds } from "@/features/activity/lists"
import { SETTINGS } from "@/platform/settings"
import { html } from "@/dom/html"
import { clockFormat } from "@/util/clock"
import { getRecentEvents, getWatchChecks, forceCheck, type ForceTarget } from "@/features/activity/data"
import { openActivity } from "@/features/activity/dialog"
import { burstLabel, peopleLabel } from "@/features/activity/labels"
import {
	chevron,
	faceStack,
	fillFaces,
	fillThumb,
	bioChange,
	timeNote,
	timeRange,
	type LogThumb,
} from "@/features/activity/logs"
import { burstKey, firstEvent, groupBursts, itemEvents, openTail } from "@/features/activity/bursts"
import { joinCounts } from "@/features/activity/countRows"
import { checkedText, checkNowButton, dayHeading, startOfDay } from "@/features/activity/shared"
import { openShell, type Shell } from "@/features/activity/shell"
import { globalSpeedSelect, loadMeter, ownSpeedSelect } from "@/features/activity/speedControl"
import {
	isPeopleEvent,
	type PeopleEvent,
	type ProfileChangeEvent,
	type RecentEvent,
} from "@/features/activity/events"
import { assertNever } from "@/util/never"
import { openTracked } from "@/features/activity/trackDialog"
import { renderYou } from "@/features/activity/you"
import { dateFormat } from "@/util/date"
import { on } from "@/dom/events"
import { closestTo, req } from "@/dom/query"

const PAGE = 20

interface Thumb {
	kind: LogThumb
	id: number
}

interface Info {
	name: string
	thumb: Thumb
	href: string
}

const gameInfo = async (ids: number[]): Promise<Map<number, Info>> =>
	new Map(
		(await gameDetails.list(ids.map(toUniverseId))).map((game) => [
			game.id,
			{
				name: game.name,
				thumb: { kind: "place", id: game.rootPlaceId },
				href: `/games/${game.rootPlaceId}`,
			},
		]),
	)

const groupInfo = async (ids: number[]): Promise<Map<number, Info>> => {
	const lists = await Promise.all(
		chunks(ids.map(toGroupId), BATCH.groups).map((batch) => groupCache.list(batch)),
	)

	return new Map(
		lists.flat().map((group) => [
			group.id,
			{
				name: group.name,
				thumb: { kind: "group", id: group.id },
				href: `/communities/${group.id}`,
			},
		]),
	)
}

/** The event's owner. Games and communities are folded into the same ids as people. */
const ownerOf = (userId: number) =>
	userId > 0
		? ({ kind: "user", id: toUserId(userId) } as const)
		: -userId % 2 === 0
			? ({ kind: "game", id: (-userId - 2) / 2 } as const)
			: ({ kind: "group", id: (-userId - 1) / 2 } as const)

const otherName = (event: PeopleEvent, others: UserNames | null) =>
	event.displayName || event.name || (others ? displayNameOf(others, event.otherId) : "")

const changeSummary = (event: ProfileChangeEvent): string => {
	switch (event.field) {
		case "name":
			return `Username changed to @${event.after}`
		case "displayName":
			return `Display name changed to ${event.after}`
		case "description":
			return bioChange(event)
		case "avatar":
			return "Avatar changed"
		case "isBanned":
			return event.after ? "Banned" : "Unbanned"
		case "groupJoined":
			return `Joined ${event.after.name}`
		case "groupLeft":
			return `No longer in ${event.before.name}`
		case "groupRole":
			return `Now ${event.after.role} in ${event.after.name}`
		case "badge":
			return `Earned ${event.after.name}`
		case "favoriteAdded":
			return `Favorited ${event.after.name}`
		case "favoriteRemoved":
			return `Unfavorited ${event.before.name}`
		case "friends":
			return `Friends ${formatNumber(event.before)} → ${formatNumber(event.after)}`
		case "friendsHidden":
			return event.after ? "Hid their friend list" : "Showed their friend list"
		case "followers":
			return `Followers ${formatNumber(event.before)} → ${formatNumber(event.after)}`
		case "followings":
			return `Following ${formatNumber(event.before)} → ${formatNumber(event.after)}`
		case "other":
			return "Profile changed"
		default:
			return assertNever(event, "profile change")
	}
}

const summarize = (event: RecentEvent, ownUserId: UserId | null, others: UserNames | null): string => {
	switch (event.kind) {
		case "profileChanged":
			return changeSummary(event)
		case "gameUpdated":
			return "Updated"
		case "shoutChanged":
			return "New shout"
		case "groupGameAdded":
			return `New game: ${event.after.name ?? "something"}`
		default:
			return `${peopleLabel(event, event.userId === ownUserId)} · ${otherName(event, others)}`
	}
}

const row = (options: {
	thumb?: Thumb | undefined
	square?: boolean
	title: string
	href?: string | undefined
	subtitle?: string
	detail?: string
	onOpen: () => void
}) => {
	const item = html`<div class="btr-friendlog-row btr-panel-row" role="button" tabindex="0">
		<img class="btr-friendlog-avatar" alt="" />
		<span class="btr-friendlog-names">
			<span class="btr-friendlog-name">${options.title}</span>
			<span class="btr-friendlog-username">${options.subtitle ?? ""}</span>
		</span>
		<span class="btr-friendlog-kind">${options.detail ?? ""}</span>
	</div>`

	const img = req(item, "img")
	img.classList.toggle("btr-panel-square", !!options.square)

	if (options.thumb) {
		fillThumb(img, options.thumb.kind, options.thumb.id)
	}

	if (options.href) {
		const link = html`<a class="btr-friendlog-name btr-panel-link" href="${options.href}"></a>`
		link.textContent = options.title
		link.title = options.href.startsWith("/users/") ? "Open profile" : "Open page"
		req(item, ".btr-friendlog-name").replaceWith(link)
	}

	on(item, "click", (ev) => {
		if (!closestTo(ev.target, "button, a")) {
			options.onOpen()
		}
	})
	on(item, "keydown", (ev: KeyboardEvent) => {
		if (ev.key === "Enter" && ev.target === item) {
			options.onOpen()
		}
	})

	return item
}

const pager = (panel: HTMLElement, next: () => Promise<boolean>) => {
	const more = html<HTMLButtonElement>`<button type="button" class="btr-activity-more">Show more</button>`

	on(more, "click", async () => {
		more.disabled = true
		const hasMore = await next()
		more.disabled = false
		more.hidden = !hasMore
		panel.append(more)
	})

	return more
}

// Later names are filled in as they arrive. Roblox can be slow to answer.
const NAMES_WAIT = 250

const RECENT_BATCH = 100
const RECENT_BURSTS = { keyOf: burstKey, dayOf: startOfDay }

const renderRecent = async (panel: HTMLElement, ownUserId: UserId | null) => {
	const list = html`<div class="btr-panel-list"></div>`
	panel.replaceChildren(list)

	let before: number | undefined
	let beforeId: number | undefined
	let lastDay: number | null = null
	let pending: RecentEvent[] = []
	let exhausted = false
	let anyShown = false

	const fetchMore = async () => {
		const events = await getRecentEvents(before, beforeId, RECENT_BATCH)

		if (!events) {
			throw new Error("recent activity didn't load")
		}

		const last = events.at(-1)

		if (last) {
			before = last.at
			beforeId = last.id
		}

		pending = joinCounts([...pending, ...events], startOfDay)
		return events.length < RECENT_BATCH
	}

	// The last run is held back until it is known to have ended, so a burst never splits across pages.
	const settledItems = () =>
		groupBursts(exhausted ? pending : pending.slice(0, openTail(pending, RECENT_BURSTS)), RECENT_BURSTS)

	const loadPage = async () => {
		let items = settledItems()

		while (!exhausted && items.length < PAGE) {
			exhausted = await fetchMore()
			items = settledItems()
		}

		const page = items.slice(0, PAGE)
		pending = pending.slice(page.reduce((sum, item) => sum + itemEvents(item).length, 0))

		if (!page.length && !anyShown) {
			panel.replaceChildren(
				html`<p class="btr-activity-empty">
					Nothing recorded yet. Watch people, or track games and communities, and what they do shows
					up here.
				</p>`,
			)
			return false
		}

		anyShown = true

		const owners = page.map((item) => ownerOf(firstEvent(item).userId))
		const userIds = owners.filter((owner) => owner.kind === "user").map((owner) => owner.id)
		const gameIds = owners.filter((owner) => owner.kind === "game").map((owner) => owner.id)
		const groupIds = owners.filter((owner) => owner.kind === "group").map((owner) => owner.id)
		const holder = html`<div class="btr-panel-page"></div>`
		list.append(holder)

		const dayBefore = lastDay
		const open = new Set<number>()
		let names: UserNames | null = null
		let others: UserNames | null = null
		let games = new Map<number, Info>()
		let groups = new Map<number, Info>()

		lastDay = startOfDay(firstEvent(must(page.at(-1), "item")).at)

		const draw = () => {
			const nodes: HTMLElement[] = []
			let day = dayBefore

			for (const [i, item] of page.entries()) {
				const first = firstEvent(item)

				if (startOfDay(first.at) !== day) {
					day = startOfDay(first.at)
					nodes.push(dayHeading(day))
				}

				nodes.push(drawItem(item, i, must(owners[i], "owner")))
			}

			holder.replaceChildren(...nodes)
		}

		const drawItem = (item: (typeof page)[number], i: number, owner: (typeof owners)[number]) => {
			const first = firstEvent(item)
			const info =
				owner.kind === "user"
					? {
							name: names ? displayNameOf(names, owner.id) : "",
							thumb: { kind: "headshot", id: owner.id } satisfies Thumb,
							href: names ? profileLink(names, owner.id) : undefined,
						}
					: ((owner.kind === "game" ? games : groups).get(owner.id) ?? {
							name: owner.kind === "game" ? "A game" : "A community",
							thumb: undefined,
							href: undefined,
						})

			// Own people events lead with the other person, as the owner's name on each adds nothing.
			const theirs = (event: RecentEvent) =>
				owner.kind === "user" && owner.id === ownUserId && isPeopleEvent(event) && event.otherId
					? event
					: null

			const eventRow = (event: RecentEvent) => {
				const person = theirs(event)

				return row({
					thumb: person ? { kind: "headshot", id: person.otherId } : info.thumb,
					square: owner.kind !== "user",
					title: person ? otherName(person, others) : info.name,
					href: person
						? person.gone || !others
							? undefined
							: profileLink(others, person.otherId)
						: info.href,
					subtitle: [dateFormat(new Date(event.at), clockFormat()), timeNote(event)]
						.filter(Boolean)
						.join(" · "),
					detail: person ? peopleLabel(person, true) : summarize(event, ownUserId, others),
					onOpen: () =>
						owner.kind === "user"
							? void openActivity(owner.id, info.name, () => false, {
									isOwn: owner.id === ownUserId,
								})
							: openTracked(owner.kind, owner.id, info.name, info.href),
				})
			}

			if (!item.burst) {
				return eventRow(first)
			}

			const rows = html`<div class="btr-burst-rows" hidden></div>`

			const expand = (expanded: boolean) => {
				if (expanded && !rows.childElementCount) {
					rows.append(...item.events.map(eventRow))
				}

				if (expanded) {
					open.add(i)
				} else {
					open.delete(i)
				}

				rows.hidden = !expanded
				summary.setAttribute("aria-expanded", String(expanded))
			}

			const summary = row({
				thumb: info.thumb,
				square: owner.kind !== "user",
				title: info.name,
				href: info.href,
				subtitle: timeRange(item.events),
				detail: burstLabel(first, item.events.length, first.userId === ownUserId),
				onOpen: () => expand(!!rows.hidden),
			})

			summary.classList.add("btr-burst-summary")
			summary.append(chevron())

			if (isPeopleEvent(first) && first.otherId) {
				const faceRow = faceStack(item.events.filter(isPeopleEvent))
				faceRow.classList.add("btr-burst-stack-small")
				fillFaces(faceRow)
				req(summary, ".btr-friendlog-kind").before(faceRow)
			}

			expand(open.has(i))
			const burst = html`<div class="btr-burst"></div>`
			burst.append(summary, rows)
			return burst
		}

		let drawn = false
		let redraw = 0

		// Items after the first draw are added in batches, at most once a frame.
		const late = () => {
			if (drawn) {
				cancelAnimationFrame(redraw)
				redraw = requestAnimationFrame(draw)
			}
		}

		const keep = <T>(promise: Promise<T>, put: (value: T) => void) =>
			promise.then(
				(value) => {
					put(value)
					late()
				},
				(err) => console.warn("[btr] recent activity", err),
			)

		const asked = [
			keep(userNames(userIds), (found) => (names = found)),
			keep(nameEvents(page.flatMap(itemEvents)), (found) => (others = found)),
			...(gameIds.length ? [keep(gameInfo([...new Set(gameIds)]), (found) => (games = found))] : []),
			...(groupIds.length
				? [keep(groupInfo([...new Set(groupIds)]), (found) => (groups = found))]
				: []),
		]

		await Promise.race([Promise.all(asked), delay(NAMES_WAIT)])
		draw()
		drawn = true

		return pending.length > 0 || !exhausted
	}

	if (await loadPage()) {
		panel.append(pager(panel, loadPage))
	}
}

const checkedOf = async (userId: UserId) => checkedText(await getWatchChecks(userId))

/** The speed everything follows and what it costs, above the lists it applies to. */
const checkingBar = (shell: Shell) => {
	const bar = html`<div class="btr-panel-checking">
		<div class="btr-panel-checking-speed">
			<span class="btr-panel-checking-label">Checking speed</span>
		</div>
	</div>`

	const select = globalSpeedSelect(shell.signal)
	must(bar.firstElementChild, "bar").append(select)
	bar.append(loadMeter(shell.signal))
	shell.upgradeSelect(req(select, "select"))

	return bar
}

const speedPicker = (shell: Shell, kind: "user" | "game" | "group", id: number) => {
	const picker = ownSpeedSelect(kind, id, shell.signal)
	picker.title = "How often this one is checked"
	return picker
}

const renderPeople = async (panel: HTMLElement, ownUserId: UserId | null, shell: Shell) => {
	const ids = watchedIds()

	if (!ids.length) {
		panel.replaceChildren(
			html`<p class="btr-activity-empty">
				Nobody watched yet. To watch someone, pick Watch activity in the ... menu on their profile.
			</p>`,
		)
		return
	}

	const list = html`<div class="btr-panel-list"></div>`
	panel.replaceChildren(checkingBar(shell), list)
	let shown = 0

	const loadPage = async () => {
		const page = ids.slice(shown, shown + PAGE)
		shown += page.length

		const [names, checked] = await Promise.all([userNames(page), Promise.all(page.map(checkedOf))])

		for (const [i, id] of page.entries()) {
			const name = displayNameOf(names, id)
			const item = row({
				thumb: { kind: "headshot", id },
				title: name,
				href: profileLink(names, id),
				subtitle: usernameOf(names, id),
				detail: checked[i] ?? "Not checked yet",
				onOpen: () =>
					void openActivity(id, name, () => false, {
						isOwn: id === ownUserId,
					}),
			})

			if (onList("watched", id)) {
				const picker = speedPicker(shell, "user", id)
				item.append(picker)
				shell.upgradeSelect(req(picker, "select"))
				item.append(
					checkNowButton({ kind: "user", id }, async () => {
						req(item, ".btr-friendlog-kind").textContent = await checkedOf(id)
					}),
				)
			}

			list.append(item)
		}

		return shown < ids.length
	}

	if (await loadPage()) {
		panel.append(pager(panel, loadPage))
	}
}

const renderTracked = async (panel: HTMLElement, kind: "game" | "group", shell: Shell) => {
	const ids = listIds(kind)

	if (!ids.length) {
		panel.replaceChildren(
			html`<p class="btr-activity-empty">
				${kind === "game" ? "No games tracked yet. To track one, pick Track activity in the ... menu on its page." : "No communities tracked yet. To track one, pick Track activity in the ... menu on its page."}
			</p>`,
		)
		return
	}

	const list = html`<div class="btr-panel-list"></div>`
	panel.replaceChildren(checkingBar(shell), list)
	let shown = 0

	const loadPage = async () => {
		const page = ids.slice(shown, shown + PAGE)
		shown += page.length

		const info = await (kind === "game" ? gameInfo(page) : groupInfo(page))

		for (const id of page) {
			const name = info.get(id)?.name ?? (kind === "game" ? `Game ${id}` : `Community ${id}`)
			const item = row({
				thumb: info.get(id)?.thumb,
				square: true,
				title: name,
				href: info.get(id)?.href,
				onOpen: () => openTracked(kind, id, name, info.get(id)?.href),
			})

			if (onList(kind, id)) {
				const picker = speedPicker(shell, kind, id)
				item.append(picker)
				shell.upgradeSelect(req(picker, "select"))
				item.append(checkNowButton({ kind, id }))
			}

			list.append(item)
		}

		return shown < ids.length
	}

	if (await loadPage()) {
		panel.append(pager(panel, loadPage))
	}
}

const setUpCheckAll = (button: HTMLButtonElement, onClose: (fn: () => void) => void) => {
	button.hidden = false
	button.textContent = "Check all"
	button.title = "Check everyone and everything now"

	const show = (progress: ActivityProgress | undefined) => {
		if (progress?.running) {
			button.disabled = true
			button.textContent = `Checking ${progress.done + 1} of ${progress.total}`
		} else if (button.disabled && progress) {
			button.disabled = false
			button.textContent = "Check all"
		}
	}

	void storage.get("activityForceProgress").then((data) => show(data.activityForceProgress))
	onClose(
		storage.onChanged("activityForceProgress", (changes) =>
			show(changes.activityForceProgress?.newValue),
		),
	)

	on(button, "click", async () => {
		button.disabled = true
		button.textContent = "Starting…"

		const result = await forceCheck({ kind: "all" } satisfies ForceTarget)

		if (!result?.ok) {
			button.textContent = result?.wait
				? `Again in ${Math.ceil(result.wait / 60e3)} min`
				: "Couldn't check"

			setTimeout(() => {
				button.disabled = false
				button.textContent = "Check all"
			}, 4000)
		}
	})
}

const addSettingsButton = (shell: Shell, reopen: () => void) => {
	const button = html<HTMLButtonElement>`<button
		type="button"
		class="btr-settings-icon-button btr-activity-settings"
		aria-label="Activity settings"
		title="Activity settings"
	>
		<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
			<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2" />
			<path
				d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		</svg>
	</button>`

	// Closed first, as a settings panel already open under it would stay there.
	on(button, "click", () => {
		req(shell.root, "button.btr-activity-close").click()

		const back = new AbortController()
		listen(
			"btr-settings-closed",
			() => {
				back.abort()
				if (!document.querySelector(".btr-activity-modal.btr-settings-open")) {
					reopen()
				}
			},
			{ signal: back.signal },
		)
		emit("btr-open-settings", "activity")
	})

	req(shell.root, ".btr-activity-close").before(button)
}

type PanelTab = "recent" | "you" | "people" | "games" | "groups"

const LIST_TABS = [
	["profile.watchedUsers", "people"],
	["profile.trackedGames", "games"],
	["profile.trackedGroups", "groups"],
] as const satisfies ReadonlyArray<readonly [string, PanelTab]>

export const openActivityPanel = (ownUserId: UserId | null, firstTab: PanelTab = "recent"): void => {
	let current = firstTab

	const shell = openShell({
		title: "Activity",
		subtitle: "Everyone and everything you keep an eye on",
		tabs: [
			["recent", "Recent"],
			["you", "You"],
			["people", "People"],
			["games", "Games"],
			["groups", "Communities"],
		],
		onTab: (tab, panel) => {
			current = tab
			if (panel.childElementCount) {
				return
			}

			const render = () =>
				tab === "recent"
					? renderRecent(panel, ownUserId)
					: tab === "you"
						? renderYou(panel, ownUserId)
						: tab === "people"
							? renderPeople(panel, ownUserId, shell)
							: renderTracked(panel, tab === "games" ? "game" : "group", shell)

			const load = () => {
				panel.dataset["loading"] = ""

				render()
					.catch(() => {
						const retry = html<HTMLButtonElement>`<button type="button" class="btr-activity-more">
							Try again
						</button>`
						on(retry, "click", load)
						panel.replaceChildren(
							html`<p class="btr-activity-empty">
								Couldn't load this. Roblox or the browser may be busy.
							</p>`,
							retry,
						)
					})
					.finally(() => delete panel.dataset["loading"])
			}

			load()
		},
	})

	// A dialog opened from a tab can change who is on its list.
	for (const [setting, tab] of LIST_TABS) {
		shell.onClose(
			SETTINGS.onChange(setting, () => {
				shell.panels[tab].replaceChildren()

				if (current === tab) {
					shell.selectTab(tab)
				}
			}),
		)
	}

	setUpCheckAll(shell.action, shell.onClose)
	addSettingsButton(shell, () => openActivityPanel(ownUserId, current))
	shell.selectTab(firstTab)
}
