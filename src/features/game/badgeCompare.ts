import type { UniverseId, UserId } from "@/api/ids"
import { defineFeature, type FeatureContext } from "@/runtime/define"
import { html } from "@/dom/html"
import { find, findAll } from "@/dom/query"
import { on } from "@/dom/events"
import { api, orNull } from "@/api"
import { awarded, type Awarded } from "@/api/cache"
import { button, iconButton } from "@/ui/button"
import { textInput } from "@/ui/input"
import { iconClass } from "@/ui/types"
import { GAME, gameUniverseId } from "@/features/game/dom"
import { getBadges } from "@/features/game/badgeList"
import { badgeIdOfUrl, compareSummary, earnedLabel, earnedTitle } from "@/features/badges/earned"
import { clockFormat } from "@/util/clock"

// Rows that appear together, such as from See More, are looked up together.
const GATHER_WAIT = 20

// Past this many badges the count would take too many calls. The rows still get marked as they show.
const SUMMARY_MAX = 500

interface Target {
	userId: UserId
	name: string
}

const rowBadgeId = (row: HTMLElement) => badgeIdOfUrl(find(row, ".badge-image>a")?.getAttribute("href") ?? "")

/** "Name: Earned Dec 4, 2026" with a tick, or "Name: Not earned". The grid drops the name. */
const compareLine = (name: string, date: Awarded) => {
	const line = html`<div class="btr-badge-compare-line text-label">
		<span class="btr-badge-compare-text"
			><span class="btr-badge-compare-who">${name}: </span
			>${date === false ? "Not earned" : earnedLabel(date)}</span
		>
	</div>`

	if (date === false) {
		line.title = `${name} hasn't earned this badge`
	} else {
		line.title = `${name}: ${earnedTitle(date, clockFormat())}`
		line.prepend(
			html`<span
				aria-hidden="true"
				class="${iconClass("regular-check", "small")} content-default"
			></span>`,
		)
	}

	return line
}

const markRow = (row: HTMLElement, name: string, date: Awarded | undefined) => {
	find(row, ".btr-badge-compare-line")?.remove()

	if (date !== undefined) {
		find(row, ".badge-data-container")?.append(compareLine(name, date))
	}
}

const findUser = async (username: string): Promise<Target | null | undefined> => {
	const found = await orNull(api.users.byUsernames({ usernames: [username], excludeBannedUsers: false }))
	const user = found?.[0]
	// Undefined when the lookup failed, null when no one has the name.
	return found ? (user ? { userId: user.id, name: user.displayName || user.name } : null) : undefined
}

const setup = (ctx: FeatureContext, badges: HTMLElement, universeId: UniverseId) => {
	const toggle = iconButton({
		icon: "regular-two-people",
		label: "Compare badges",
		size: "small",
		className: "btr-badge-compare-toggle",
	})
	toggle.setAttribute("aria-expanded", "false")

	const { element: field, input } = textInput({
		label: "Username to compare with",
		placeholder: "Username",
		size: "small",
		icon: "regular-person",
		maxLength: 20,
		className: "btr-badge-compare-input",
	})
	const go = button({ label: "Compare", size: "small", className: "btr-badge-compare-go" })
	const clear = button({ label: "Clear", size: "small", className: "btr-badge-compare-clear" })
	const status = html`<span
		class="btr-badge-compare-status text-body-small content-muted"
		role="status"
	></span>`
	const bar = html`<div class="btr-badge-compare" hidden></div>`
	bar.append(field, go, clear, status)
	clear.hidden = true

	let target: Target | null = null
	let run = 0
	const queue = new Set<HTMLElement>()
	let timer: ReturnType<typeof setTimeout> | undefined

	const rows = () => findAll(badges, GAME.badgeRow)

	const markRows = async (list: HTMLElement[]) => {
		const id = run
		const who = target

		if (!who) {
			return
		}

		const ids = list.flatMap((row) => rowBadgeId(row) ?? [])
		const found = await awarded.getMany(who.userId, ids, { signal: ctx.signal })

		if (id !== run) {
			return
		}

		if (found.size < new Set(ids).size) {
			status.textContent = "Couldn't load all of their badges. Try again in a minute"
		}

		for (const row of list) {
			const badgeId = rowBadgeId(row)
			markRow(row, who.name, badgeId ? found.get(badgeId) : undefined)
		}
	}

	const showSummary = async (who: Target) => {
		const id = run
		const all = await getBadges(universeId)

		if (!all || all.length > SUMMARY_MAX || id !== run) {
			return
		}

		const found = await awarded.getMany(
			who.userId,
			all.map((badge) => badge.id),
			{ signal: ctx.signal },
		)

		const summary = compareSummary(who.name, found, all.length)

		if (id === run && summary) {
			status.textContent = summary
		}
	}

	const reset = () => {
		run++
		target = null
		queue.clear()
		status.textContent = ""
		clear.hidden = true
		rows().forEach((row) => markRow(row, "", undefined))
	}

	const compare = async () => {
		const username = input.value.trim()

		if (!username) {
			input.focus()
			return
		}

		reset()
		const id = run
		status.textContent = "Looking them up…"
		go.disabled = true

		const user = await findUser(username)
		go.disabled = false

		if (id !== run || ctx.signal.aborted) {
			return
		}

		if (!user) {
			status.textContent =
				user === null ? `No one is called ${username}` : "Couldn't look them up. Try again"
			return
		}

		target = user
		clear.hidden = false
		status.textContent = ""
		void showSummary(user)
		void markRows(rows())
	}

	on(toggle, "click", () => {
		const open = bar.hidden
		bar.hidden = !open
		toggle.setAttribute("aria-expanded", String(open))

		if (open) {
			input.focus()
		}
	})
	on(go, "click", () => void compare())
	on(clear, "click", () => {
		reset()
		input.value = ""
		input.focus()
	})
	on(input, "keydown", (ev) => {
		if (ev.key === "Enter") {
			ev.preventDefault()
			void compare()
		}
	})

	// The rebuilt badges list uses h3.
	ctx.watch(
		".container-header",
		(header) => {
			const tools = find(header, ":scope > .btr-badge-tools")
			if (tools) {
				tools.before(toggle)
			} else {
				header.append(toggle)
			}
			header.after(bar)
		},
		{ root: badges, once: true },
	)

	ctx.watch<HTMLElement>(
		GAME.badgeRow,
		(row) => {
			if (!target) {
				return
			}

			queue.add(row)
			clearTimeout(timer)
			timer = setTimeout(() => {
				const list = [...queue]
				queue.clear()
				void markRows(list)
			}, GATHER_WAIT)
		},
		{ root: badges },
	)
}

export const badgeCompareFeature = defineFeature({
	id: "badgeCompare",
	settings: ["gamedetails.enabled", "gamedetails.compareBadges"],
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const page = await ctx.waitFor<HTMLElement>(GAME.page)
		const badges = page && (await ctx.waitFor<HTMLElement>(GAME.badges, { root: page }))
		const universeId = badges && (await gameUniverseId(ctx))

		if (badges && universeId) {
			setup(ctx, badges, universeId)
		}
	},
})
