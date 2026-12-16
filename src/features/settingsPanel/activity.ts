import { toUniverseId } from "@/api/ids"
import { games as gameCache, groups as groupCache } from "@/api/cache"
import { displayNameOf, isGone, userNames, usernameOf } from "@/features/activity/users"
import { html } from "@/dom/html"
import { SETTINGS } from "@/platform/settings"
import { loggedInUser } from "@/runtime/user"
import { openActivity } from "@/features/activity/dialog"
import { setOnList } from "@/features/activity/lists"
import { openTracked, type TrackedKind } from "@/features/activity/trackDialog"
import {
	clearActivityBefore,
	formatBytes,
	getActivityUsage,
	trackedUsageText,
} from "@/features/activity/data"
import { exportActivity } from "@/features/activity/backup"
import { setupImport } from "@/features/settingsPanel/backup"
import { confirmClick } from "@/features/settingsPanel/rows"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { globalSpeedControl, ownSpeedSelect } from "@/features/activity/speedControl"
import type { Watchable } from "@/features/activity/schedule"
import { on } from "@/dom/events"
import { backgroundScript } from "@/platform/messaging"
import { dateFormat } from "@/util/date"
import { req } from "@/dom/query"
import { messageOf, must } from "@/util"
import { confirm } from "@/ui/dialog"
import { openActivityPanel } from "@/features/activity/open"
import { DAY, MINUTE } from "@/util/time"

/** The Activity page's own rows, wired up by setupStoredActivity. */
export const activityRows = {
	friendLog: () =>
		html`<div class="btr-setting-row" data-search="friend log unfriend removed added history">
			<div class="btr-setting-text">
				<span class="btr-setting-label">View Friend Log</span>
				<span class="btr-setting-desc">Everyone added to or removed from your friends</span>
			</div>
			<button type="button" class="btr-settings-button btr-activity-friendlog">View</button>
		</div>`,

	activityPanel: () =>
		html`<div class="btr-setting-row" data-search="activity panel watched tracked timeline recent">
			<div class="btr-setting-text">
				<span class="btr-setting-label">Activity Panel</span>
				<span class="btr-setting-desc"
					>Everyone and everything you keep an eye on, and what they did</span
				>
			</div>
			<button type="button" class="btr-settings-button btr-activity-open-panel">Open</button>
		</div>`,

	checkSpeed: () => [
		html`<p class="btr-exp-intro">
			How often ReBTRoblox checks on the people, games and communities below. Faster spots changes
			sooner but asks Roblox more often. Each one can also have its own speed.
		</p>`,
		html`<div
			class="btr-setting-card btr-activity-speed"
			data-search="checking speed frequency often interval rate limit"
		></div>`,
	],

	watched: () => [
		html`<p class="btr-exp-intro">
			ReBTRoblox checks on these people in the background. It records where they are, friends they add
			or remove, and changes to their profile. To watch someone, pick Watch activity in the ... menu on
			their profile.
		</p>`,
		html`<div class="btr-setting-card btr-activity-watched"></div>`,
	],

	tracked: () => [
		html`<p class="btr-exp-intro">
			ReBTRoblox checks these in the background. For games it records players, visits and updates. For
			communities it records members, shouts and new games. To track one, pick Track activity in the ...
			menu on its page.
		</p>`,
		html`<div class="btr-setting-card btr-activity-tracked"></div>`,
	],

	activityUsage: () =>
		html`<div class="btr-setting-row btr-activity-usage-row" data-search="storage size usage space">
			<div class="btr-setting-text">
				<span class="btr-setting-label">Space Used</span>
				<span class="btr-setting-desc btr-activity-usage-text">Checking…</span>
				<span class="btr-activity-meter" aria-hidden="true"><span></span></span>
				<span class="btr-activity-warning" hidden></span>
				<span class="btr-setting-desc btr-activity-tracked-usage" hidden></span>
			</div>
		</div>`,

	activityClearOld: () =>
		html`<div class="btr-setting-row" data-search="clear old entries delete">
			<div class="btr-setting-text">
				<span class="btr-setting-label">Clear Old Entries</span>
				<span class="btr-setting-desc">Deletes activity last seen before then</span>
			</div>
			<div class="btr-activity-clear-controls">
				<span class="btr-select"
					><select class="btr-activity-age" aria-label="Clear entries older than">
						<option value="7">Older than a week</option>
						<option value="30" selected>Older than a month</option>
						<option value="90">Older than 3 months</option>
						<option value="180">Older than 6 months</option>
						<option value="365">Older than a year</option>
					</select></span
				>
				<button type="button" class="btr-settings-button btr-activity-clear-old">Clear</button>
			</div>
		</div>`,

	activityExport: () =>
		html`<div class="btr-setting-row" data-search="export download backup json">
			<div class="btr-setting-text">
				<span class="btr-setting-label">Export</span>
				<span class="btr-setting-desc btr-activity-export-text"
					>Downloads everything recorded, and who you watch and track, as a JSON file. It holds what
					you recorded about other people, so keep it to yourself</span
				>
			</div>
			<button type="button" class="btr-settings-button btr-activity-export">Export</button>
		</div>`,

	activityImport: () =>
		html`<div class="btr-setting-row" data-search="import restore backup json">
			<div class="btr-setting-text">
				<span class="btr-setting-label">Import</span>
				<span class="btr-setting-desc btr-activity-import-text"
					>Adds activity from an export, keeping what is already here</span
				>
			</div>
			<div class="btr-activity-clear-controls">
				<button type="button" class="btr-settings-button btr-activity-import-cancel" hidden>
					Cancel
				</button>
				<button type="button" class="btr-settings-button btr-activity-import">Import</button>
			</div>
			<input type="file" class="btr-activity-import-file" accept=".json,application/json" hidden />
		</div>`,

	keptDetails: () =>
		html`<div
			class="btr-setting-row"
			data-search="saved hidden profile details bio usernames friend lists clear"
		>
			<div class="btr-setting-text">
				<span class="btr-setting-label">Saved Profile Details</span>
				<span class="btr-setting-desc btr-kept-count">Checking…</span>
			</div>
			<button type="button" class="btr-settings-button btr-settings-button-alert btr-kept-clear">
				Clear
			</button>
		</div>`,

	activityClearAll: () =>
		html`<div class="btr-setting-row" data-search="clear all activity delete everything">
			<div class="btr-setting-text">
				<span class="btr-setting-label">Clear All Activity</span>
				<span class="btr-setting-desc"
					>Deletes everything recorded, saved profile details too. Settings are kept</span
				>
			</div>
			<button
				type="button"
				class="btr-settings-button btr-settings-button-alert btr-activity-clear-all"
			>
				Clear all
			</button>
		</div>`,
}

export const setupStoredActivity = (modal: OpenSettingsModal) => {
	const page = must(modal.contentDivs["activity"], "activity page")
	const row = req(page, ".btr-activity-usage-row")
	const text = req(page, ".btr-activity-usage-text")
	const meter = req(page, ".btr-activity-meter")
	const warning = req(page, ".btr-activity-warning")
	const tracked = req(page, ".btr-activity-tracked-usage")

	const keptCount = req(page, ".btr-kept-count")
	const keptClear = req(page, "button.btr-kept-clear")

	const refreshKept = async () => {
		const people = await backgroundScript.ask("activityKeptCount").catch(() => null)
		keptCount.textContent =
			people === null || people === undefined
				? "Couldn't read the saved details"
				: people
					? `Bios, past usernames and friend lists saved for ${people.toLocaleString("en-US")} ${people === 1 ? "person" : "people"}`
					: "Nothing saved yet"
		keptClear.disabled = !people
	}

	const refresh = async () => {
		void refreshKept()
		const usage = await getActivityUsage()

		if (!usage) {
			text.textContent = "Couldn't read the stored activity"
			return
		}

		const share = usage.limitBytes ? usage.bytes / usage.limitBytes : 0
		const entries = (usage.presence + usage.events).toLocaleString("en-US")
		const since = usage.oldest ? ` since ${dateFormat(new Date(usage.oldest), "MMM D, YYYY")}` : ""

		text.textContent =
			`${formatBytes(usage.bytes)}${usage.limitBytes ? ` of ${formatBytes(usage.limitBytes)}` : ""}` +
			` · ${entries} entries${since}`

		meter.hidden = !usage.limitBytes
		req(meter, "span").style.width = `${Math.min(100, share * 100)}%`
		row.dataset["level"] = share >= 1 ? "full" : share >= 0.8 ? "high" : ""

		warning.hidden = share < 0.8
		warning.textContent =
			share >= 1
				? "Full. New activity isn't recorded until you clear some or raise the limit."
				: "Nearly full. Recording stops once it reaches the limit."

		tracked.hidden = !usage.samples
		tracked.textContent = trackedUsageText(usage)
	}

	req(page, ".btr-activity-speed").append(globalSpeedControl(new AbortController().signal))

	on(req(page, ".btr-activity-open-panel"), "click", () => {
		openActivityPanel(loggedInUser > 0 ? loggedInUser : null)
	})

	// Rows are rebuilt on every list change, so each build's pickers stop listening with it.
	const pickers = { watched: new AbortController(), tracked: new AbortController() }

	const speedPicker = (list: keyof typeof pickers, kind: Watchable, id: number) => {
		const picker = ownSpeedSelect(kind, id, pickers[list].signal)
		modal["upgradeSelect"]?.(req(picker, "select"))
		return picker
	}

	const rebuilding = (list: keyof typeof pickers) => {
		pickers[list].abort()
		pickers[list] = new AbortController()
	}

	const watchedCard = req(page, ".btr-activity-watched")

	const refreshWatched = async () => {
		const ids = SETTINGS.get("profile.watchedUsers")

		if (!ids.length) {
			watchedCard.replaceChildren(
				html`<div class="btr-setting-row">
					<span class="btr-setting-desc">No one yet.</span>
				</div>`,
			)
			return
		}

		const names = await userNames(ids)
		rebuilding("watched")

		watchedCard.replaceChildren(
			...ids.map((id) => {
				const user = names.get(id)
				const row = html`<div class="btr-setting-row">
					<div class="btr-setting-text">
						<a class="btr-setting-label" href="/users/${id}/profile"
							>${displayNameOf(names, id)}</a
						>
						<span class="btr-setting-desc">${usernameOf(names, id)}</span>
					</div>
					<button type="button" class="btr-settings-button btr-activity-view">Activity</button>
					<button type="button" class="btr-settings-button">Stop watching</button>
				</div>`

				if (isGone(names, id)) {
					req(row, ".btr-setting-label").removeAttribute("href")
				}

				on(req(row, ".btr-activity-view"), "click", () => {
					void openActivity(id, user ? `@${user.name}` : displayNameOf(names, id), () => false)
				})
				on(req(row, "button:last-child"), "click", () => setOnList("watched", id, false))
				req(row, ".btr-setting-text").after(speedPicker("watched", "user", id))
				return row
			}),
		)
	}

	SETTINGS.onChange("profile.watchedUsers", () => void refreshWatched())

	const trackedCard = req(page, ".btr-activity-tracked")

	const refreshTracked = async () => {
		const games = SETTINGS.get("profile.trackedGames")
		const groups = SETTINGS.get("profile.trackedGroups")

		if (!games.length && !groups.length) {
			trackedCard.replaceChildren(
				html`<div class="btr-setting-row">
					<span class="btr-setting-desc">Nothing yet.</span>
				</div>`,
			)
			return
		}

		const [gameData, groupData] = await Promise.all([
			games.length ? gameCache.list(games.map(toUniverseId)) : null,
			groups.length ? groupCache.list(groups) : null,
		])

		const names = new Map<string, { name: string; href: string }>()

		for (const game of gameData ?? []) {
			names.set(`game:${game.id}`, { name: game.name, href: `/games/${game.rootPlaceId}` })
		}

		for (const group of groupData ?? []) {
			names.set(`group:${group.id}`, { name: group.name, href: `/communities/${group.id}` })
		}

		const row = (kind: TrackedKind, id: number) => {
			const known = names.get(`${kind}:${id}`)
			const name = known?.name ?? (kind === "game" ? `Game ${id}` : `Community ${id}`)
			const element = html`<div class="btr-setting-row">
				<div class="btr-setting-text">
					<a class="btr-setting-label" href="${known?.href ?? "#"}">${name}</a>
					<span class="btr-setting-desc">${kind === "game" ? "Game" : "Community"}</span>
				</div>
				<button type="button" class="btr-settings-button btr-activity-view">Activity</button>
				<button type="button" class="btr-settings-button">Stop tracking</button>
			</div>`

			on(req(element, ".btr-activity-view"), "click", () => openTracked(kind, id, name, known?.href))
			on(req(element, "button:last-child"), "click", () => setOnList(kind, id, false))
			req(element, ".btr-setting-text").after(speedPicker("tracked", kind, id))
			return element
		}

		rebuilding("tracked")
		trackedCard.replaceChildren(
			...games.map((id) => row("game", id)),
			...groups.map((id) => row("group", id)),
		)
	}

	SETTINGS.onChange("profile.trackedGames", () => void refreshTracked())
	SETTINGS.onChange("profile.trackedGroups", () => void refreshTracked())

	modal["refreshActivity"] = () => {
		void refreshWatched()
		void refreshTracked()
		return refresh()
	}
	// The background works the new limit out first.
	SETTINGS.onChange("profile.activityLimit", () => setTimeout(refresh, 300))
	SETTINGS.onChange("profile.trackedLimit", () => setTimeout(refresh, 300))

	const clearOld = req(page, "button.btr-activity-clear-old")
	const clearAll = req(page, "button.btr-activity-clear-all")

	const clear = async (button: HTMLButtonElement, before: number | null) => {
		const label = button.textContent
		clearOld.disabled = clearAll.disabled = true
		button.textContent = "Clearing…"

		const cleared = await clearActivityBefore(before).catch(() => null)

		button.textContent = label
		clearOld.disabled = clearAll.disabled = false
		await refresh()

		if (!cleared) {
			text.textContent = "Couldn't clear all of it. Try again in a moment."
		}
	}

	confirmClick(clearOld, () => {
		const days = Number(req(page, "select.btr-activity-age").value)
		void clear(clearOld, Date.now() - days * DAY)
	})

	confirmClick(keptClear, () => {
		void backgroundScript.ask("activityKeptClear").then(refreshKept)
	})

	on(clearAll, "click", async () => {
		const sure = await confirm({
			title: "Delete all activity?",
			warning:
				"This can't be undone. Once deleted, this data is gone for good and nobody can recover it.",
			text: "Everything ReBTRoblox has recorded will be deleted. That includes online history, friend changes, tracked counts and saved profile details. Export a backup first if you might want any of it back.",
			confirm: "Delete all",
			destructive: true,
			wait: 10,
		})

		if (sure) {
			void clear(clearAll, null)
		}
	})

	on(req(page, ".btr-activity-friendlog"), "click", () => {
		if (loggedInUser > 0) {
			void openActivity(loggedInUser, "You", () => false, { tab: "friends", isOwn: true })
		}
	})

	const exportText = req(page, ".btr-activity-export-text")
	const exportDefault = exportText.textContent

	on(req(page, ".btr-activity-export"), "click", async () => {
		try {
			const link = document.createElement("a")
			link.href = URL.createObjectURL(await exportActivity())
			link.download = `rebtroblox-private-activity-${dateFormat(new Date(), "YYYY-MM-DD")}.json`
			link.click()
			setTimeout(() => URL.revokeObjectURL(link.href), MINUTE)
			exportText.textContent = exportDefault
		} catch (err) {
			exportText.textContent = `Couldn't export: ${messageOf(err)}`
		}
	})

	setupImport({
		text: req(page, ".btr-activity-import-text"),
		button: req(page, "button.btr-activity-import"),
		cancel: req(page, "button.btr-activity-import-cancel"),
		input: req(page, "input.btr-activity-import-file"),
		full: false,
		onDone: refresh,
	})
}
