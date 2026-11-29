import { BATCH, chunks } from "@/rbx/requests"
import { getJson } from "@/core/util"
import { userNames } from "@/feat/activity/users"
import { listIds, onList } from "@/feat/activity/lists"
import { html } from "@/core/html"
import { clockFormat } from "@/feat/clock"
import { getRecentEvents, getWatchChecks, forceCheck, type ForceTarget } from "@/feat/activity/data"
import { openActivity } from "@/feat/activity/dialog"
import { burstLabel, peopleLabel } from "@/feat/activity/labels"
import { chevron, faceStack, STACK_SIZE, thumbnails, timeRange } from "@/feat/activity/logs"
import { burstKey, groupBursts, itemEvents, openTail } from "@/feat/activity/bursts"
import { checkedAgo, checkNowButton, dayHeading, startOfDay } from "@/feat/activity/shared"
import { openShell, type Shell } from "@/feat/activity/shell"
import { globalSpeedSelect, loadMeter, ownSpeedSelect } from "@/feat/activity/speedControl"
import type { ActivityEvent } from "@/feat/activity/store"
import { openTracked } from "@/feat/activity/trackDialog"
import { renderYou } from "@/feat/activity/you"

const PAGE = 20

const gameInfo = async (ids: number[]) => {
	const info = new Map<number, { name: string; icon?: string | undefined; href?: string }>()

	for (const batch of chunks(ids, BATCH.games)) {
		const json = await getJson(`https://games.roblox.com/v1/games?universeIds=${batch.join(",")}`)
		const games: any[] = json?.data ?? []
		const iconOf = await thumbnails(
			"place",
			games.map((game) => game.rootPlaceId),
		)

		for (const game of games) {
			info.set(game.id, {
				name: game.name,
				icon: iconOf(game.rootPlaceId),
				href: `/games/${game.rootPlaceId}`,
			})
		}
	}

	return info
}

const groupInfo = async (ids: number[]) => {
	const info = new Map<number, { name: string; icon?: string | undefined; href?: string }>()

	for (const group of chunks(ids, BATCH.groups)) {
		const batch = group.join(",")
		const [groups, icons] = await Promise.all([
			getJson(`https://groups.roblox.com/v2/groups?groupIds=${batch}`),
			getJson(
				`https://thumbnails.roblox.com/v1/groups/icons?groupIds=${batch}&size=150x150&format=Png`,
			),
		])
		const iconOf = new Map<number, string>(
			(icons?.data ?? []).map((item: any) => [item.targetId, item.imageUrl]),
		)

		for (const group of groups?.data ?? []) {
			info.set(group.id, {
				name: group.name,
				icon: iconOf.get(group.id),
				href: `/communities/${group.id}`,
			})
		}
	}

	return info
}

/** Whose event it is: a person, or a game or community folded into the same ids. */
const ownerOf = (userId: number) =>
	userId > 0
		? ({ kind: "user", id: userId } as const)
		: -userId % 2 === 0
			? ({ kind: "game", id: (-userId - 2) / 2 } as const)
			: ({ kind: "group", id: (-userId - 1) / 2 } as const)

const otherName = (event: ActivityEvent) => event.displayName || event.name || `User ${event.otherId}`

const named = (value: unknown) => (value as { name?: string } | undefined)?.name ?? "something"

const summarize = (event: ActivityEvent, ownUserId: number | null): string => {
	if (event.kind === "profileChanged") {
		const before = event.before as any
		const after = event.after as any

		switch (event.field) {
			case "name":
				return `Username changed to @${after}`
			case "displayName":
				return `Display name changed to ${after}`
			case "description":
				return after ? "Bio changed" : "Bio cleared"
			case "avatar":
				return "Avatar changed"
			case "isBanned":
				return after ? "Banned" : "Unbanned"
			case "groupJoined":
				return `Joined ${named(after)}`
			case "groupLeft":
				return `Left ${named(before)}`
			case "groupRole":
				return `Now ${after?.role ?? "a new role"} in ${named(after)}`
			case "badge":
				return `Earned ${named(after)}`
			case "favoriteAdded":
				return `Favorited ${named(after)}`
			case "favoriteRemoved":
				return `Unfavorited ${named(before)}`
			case "followers":
				return `Followers ${before} → ${after}`
			case "followings":
				return `Following ${before} → ${after}`
			default:
				return "Profile changed"
		}
	}

	if (event.kind === "gameUpdated") {
		return "Updated"
	}

	if (event.kind === "shoutChanged") {
		return "New shout"
	}

	if (event.kind === "groupGameAdded") {
		return `New game: ${named(event.after)}`
	}

	return `${peopleLabel(event, event.userId === ownUserId)} · ${otherName(event)}`
}

const row = (options: {
	image?: string | undefined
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

	const img = item.$req<HTMLImageElement>("img")
	img.classList.toggle("btr-panel-square", !!options.square)

	if (options.image) {
		img.src = options.image
	}

	if (options.href) {
		const link = html`<a class="btr-friendlog-name btr-panel-link" href="${options.href}"></a>`
		link.textContent = options.title
		link.title = options.href.startsWith("/users/") ? "Open profile" : "Open page"
		item.$req(".btr-friendlog-name").replaceWith(link)
	}

	item.$on("click", (ev: Event) => {
		if (!(ev.target as Element).closest("button, a")) {
			options.onOpen()
		}
	})
	item.$on("keydown", (ev: KeyboardEvent) => {
		if (ev.key === "Enter" && ev.target === item) {
			options.onOpen()
		}
	})

	return item
}

const pager = (panel: HTMLElement, next: () => Promise<boolean>) => {
	const more = html<HTMLButtonElement>`<button type="button" class="btr-activity-more">Show more</button>`

	more.$on("click", async () => {
		more.disabled = true
		const hasMore = await next()
		more.disabled = false
		more.hidden = !hasMore
		panel.append(more)
	})

	return more
}

const RECENT_BATCH = 100
const RECENT_BURSTS = { keyOf: burstKey, dayOf: startOfDay }

const renderRecent = async (panel: HTMLElement, ownUserId: number | null) => {
	const list = html`<div class="btr-panel-list"></div>`
	panel.replaceChildren(list)

	let before: number | undefined
	let beforeId: number | undefined
	let lastDay: number | null = null
	let pending: ActivityEvent[] = []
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

		pending.push(...events)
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

		const owners = page.map((item) => ownerOf(itemEvents(item)[0].userId))
		const userIds = owners.filter((owner) => owner.kind === "user").map((owner) => owner.id)
		const gameIds = owners.filter((owner) => owner.kind === "game").map((owner) => owner.id)
		const groupIds = owners.filter((owner) => owner.kind === "group").map((owner) => owner.id)
		const stacked = page.flatMap((item) =>
			item.burst
				? [...new Set(item.events.map((event) => event.otherId))].slice(0, STACK_SIZE)
				: [item.event.otherId],
		)

		const [names, faces, games, groups] = await Promise.all([
			userNames([...new Set(userIds)]),
			thumbnails("headshot", [...userIds, ...stacked.filter((id): id is number => !!id)]),
			gameInfo([...new Set(gameIds)]),
			groupInfo([...new Set(groupIds)]),
		])

		for (const [i, item] of page.entries()) {
			const first = itemEvents(item)[0]
			const day = startOfDay(first.at)

			if (day !== lastDay) {
				lastDay = day
				list.append(dayHeading(day))
			}

			const owner = owners[i]
			const info =
				owner.kind === "user"
					? {
							name: names.get(owner.id)?.displayName ?? `User ${owner.id}`,
							icon: faces(owner.id),
							href: `/users/${owner.id}/profile`,
						}
					: ((owner.kind === "game" ? games : groups).get(owner.id) ?? {
							name: owner.kind === "game" ? "A game" : "A community",
							icon: undefined,
							href: undefined,
						})

			// Your own people events lead with the other person; your name on each says nothing.
			const theirs = (event: ActivityEvent) =>
				owner.kind === "user" && owner.id === ownUserId && !!event.otherId

			const eventRow = (event: ActivityEvent) =>
				row({
					image: theirs(event) ? faces(event.otherId!) : info.icon,
					square: owner.kind !== "user",
					title: theirs(event) ? otherName(event) : info.name,
					href: theirs(event) ? `/users/${event.otherId}/profile` : info.href,
					subtitle: new Date(event.at).$format(clockFormat()),
					detail: theirs(event) ? peopleLabel(event, true) : summarize(event, ownUserId),
					onOpen: () =>
						owner.kind === "user"
							? void openActivity(owner.id, info.name, () => false, {
									isOwn: owner.id === ownUserId,
								})
							: openTracked(owner.kind, owner.id, info.name, info.href),
				})

			if (!item.burst) {
				list.append(eventRow(first))
				continue
			}

			const rows = html`<div class="btr-burst-rows" hidden></div>`
			const summary = row({
				image: info.icon,
				square: owner.kind !== "user",
				title: info.name,
				href: info.href,
				subtitle: timeRange(item.events),
				detail: burstLabel(first, item.events.length, first.userId === ownUserId),
				onOpen: () => {
					if (!rows.childElementCount) {
						rows.append(...item.events.map(eventRow))
					}

					rows.hidden = !rows.hidden
					summary.setAttribute("aria-expanded", String(!rows.hidden))
				},
			})

			summary.classList.add("btr-burst-summary")
			summary.setAttribute("aria-expanded", "false")
			summary.append(chevron())

			if (first.otherId) {
				const faceRow = faceStack(item.events)
				faceRow.classList.add("btr-burst-stack-small")
				faceRow.$findAll<HTMLImageElement>("img[data-user]").forEach((img) => {
					const url = faces(Number(img.dataset.user))
					if (url) {
						img.src = url
					}
				})
				summary.$req(".btr-friendlog-kind").before(faceRow)
			}

			const burst = html`<div class="btr-burst"></div>`
			burst.append(summary, rows)
			list.append(burst)
		}

		return pending.length > 0 || !exhausted
	}

	if (await loadPage()) {
		panel.append(pager(panel, loadPage))
	}
}

const lastChecked = async (userId: number) => {
	const checks = await getWatchChecks(userId)
	const times = Object.values(checks ?? {}).filter((at): at is number => typeof at === "number")
	return times.length ? Math.max(...times) : null
}

/** The speed everything follows and what it costs, above the lists it applies to. */
const checkingBar = (shell: Shell) => {
	const bar = html`<div class="btr-panel-checking">
		<div class="btr-panel-checking-speed">
			<span class="btr-panel-checking-label">Checking speed</span>
		</div>
	</div>`

	const select = globalSpeedSelect(shell.signal)
	bar.firstElementChild!.append(select)
	bar.append(loadMeter(shell.signal))
	shell.upgradeSelect(select.$req("select"))

	return bar
}

const speedPicker = (shell: Shell, kind: "user" | "game" | "group", id: number) => {
	const picker = ownSpeedSelect(kind, id, shell.signal)
	picker.title = "How often this one is checked"
	return picker
}

const renderPeople = async (panel: HTMLElement, ownUserId: number | null, shell: Shell) => {
	const ids = listIds("watched")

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

		const [names, faces, checked] = await Promise.all([
			userNames(page),
			thumbnails("headshot", page),
			Promise.all(page.map(lastChecked)),
		])

		for (const [i, id] of page.entries()) {
			const name = names.get(id)
			const item = row({
				image: faces(id),
				title: name?.displayName ?? `User ${id}`,
				href: `/users/${id}/profile`,
				subtitle: name ? `@${name.name}` : "",
				detail: checked[i] ? `Checked ${checkedAgo(checked[i]!)}` : "Not checked yet",
				onOpen: () =>
					void openActivity(id, name?.displayName ?? `User ${id}`, () => false, {
						isOwn: id === ownUserId,
					}),
			})

			if (onList("watched", id)) {
				const picker = speedPicker(shell, "user", id)
				item.append(picker)
				shell.upgradeSelect(picker.$req("select"))
				item.append(
					checkNowButton({ kind: "user", id }, async () => {
						const at = await lastChecked(id)
						item.$req(".btr-friendlog-kind").textContent = at
							? `Checked ${checkedAgo(at)}`
							: "Not checked yet"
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
				image: info.get(id)?.icon,
				square: true,
				title: name,
				href: info.get(id)?.href,
				onOpen: () => openTracked(kind, id, name, info.get(id)?.href),
			})

			if (onList(kind, id)) {
				const picker = speedPicker(shell, kind, id)
				item.append(picker)
				shell.upgradeSelect(picker.$req("select"))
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

const PROGRESS_KEY = "activityForceProgress"

interface Progress {
	done: number
	total: number
	running: boolean
}

const setUpCheckAll = (button: HTMLButtonElement, onClose: (fn: () => void) => void) => {
	button.hidden = false
	button.textContent = "Check all"
	button.title = "Check everyone and everything now"

	const show = (progress: Progress | undefined) => {
		if (progress?.running) {
			button.disabled = true
			button.textContent = `Checking ${progress.done + 1} of ${progress.total}`
		} else if (button.disabled && progress) {
			button.disabled = false
			button.textContent = "Check all"
		}
	}

	chrome.storage.local.get(PROGRESS_KEY, (data) => show(data?.[PROGRESS_KEY] as Progress | undefined))

	const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
		if (area === "local" && changes[PROGRESS_KEY]) {
			show(changes[PROGRESS_KEY].newValue as Progress | undefined)
		}
	}

	chrome.storage.onChanged.addListener(onChanged)
	onClose(() => chrome.storage.onChanged.removeListener(onChanged))

	button.$on("click", async () => {
		button.disabled = true
		button.textContent = "Starting…"

		const result = await forceCheck({ kind: "all" } satisfies ForceTarget)

		if (!result?.ok) {
			button.textContent = result?.wait
				? `Again in ${Math.ceil(result.wait / 60e3)} min`
				: "Could not check"

			setTimeout(() => {
				button.disabled = false
				button.textContent = "Check all"
			}, 4000)
		}
	})
}

const addSettingsButton = (shell: Shell) => {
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

	// Closed first, as the settings panel opens beneath anything already open.
	button.$on("click", () => {
		shell.root.$req<HTMLButtonElement>(".btr-activity-close").click()
		document.dispatchEvent(new CustomEvent("btr-open-settings", { detail: "activity" }))
	})

	shell.root.$req(".btr-activity-close").before(button)
}

export const openActivityPanel = (ownUserId: number | null): void => {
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
				panel.dataset.loading = ""

				render()
					.catch(() => {
						const retry = html<HTMLButtonElement>`<button type="button" class="btr-activity-more">
							Try again
						</button>`
						retry.$on("click", load)
						panel.replaceChildren(
							html`<p class="btr-activity-empty">
								Couldn't load this. Roblox or the browser may be busy.
							</p>`,
							retry,
						)
					})
					.finally(() => delete panel.dataset.loading)
			}

			load()
		},
	})

	setUpCheckAll(shell.action, shell.onClose)
	addSettingsButton(shell)
	shell.selectTab("recent")
}
