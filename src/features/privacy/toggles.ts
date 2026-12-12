import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { STATE_LAYER } from "@/ui/stateLayer"
import { exit } from "@/ui/motion"
import { html } from "@/dom/html"
import { api, isApiError, orNull } from "@/api"
import { SETTINGS } from "@/platform/settings"
import {
	readPrivacy,
	saveError,
	savesWithV2,
	valueLabel,
	type PrivacyKey,
	type PrivacyState,
} from "@/features/privacy/options"
import { loggedInUserPromise } from "@/runtime/user"
import { on } from "@/dom/events"
import { nodeOf, req } from "@/dom/query"
import { onEscape, rememberFocus, showPopup, tabStops } from "@/ui/layers"

const SETTING = "general.privacyToggles"

const MENU_GAP = 4

// Roblox's own menu and menu item classes, so the menu follows its theme.
const MENU_CLASS =
	"btr-privacy-menu foundation-web-menu bg-surface-100 stroke-standard stroke-default shadow-transient-high radius-large"
const ITEM_CLASS =
	"relative clip group/interactable focus-visible:outline-focus disabled:outline-none foundation-web-menu-item flex items-center content-default text-truncate-split cursor-pointer stroke-none bg-none text-align-x-left width-full text-body-large padding-x-large padding-y-medium gap-x-large radius-medium"
const ICON = (name: string, size = "medium") =>
	`grow-0 shrink-0 basis-auto icon icon-regular-${name} size-[var(--icon-size-${size})] [vertical-align:middle]`

let item: HTMLElement | null = null
let menu: HTMLElement | null = null
let menuLayer: AbortController | null = null
let restoreFocus: (() => void) | null = null
let states: PrivacyState[] | null = null
let loadFailed = false
let expanded: PrivacyKey | null = null

const saving = new Set<PrivacyKey>()
const errors = new Map<PrivacyKey, string>()

const buildItem = () =>
	html`<li id="btr-navbar-privacy" class="navbar-icon-item">
		<button
			type="button"
			class="btn-navigation-nav-settings-md"
			aria-label="Privacy"
			title="Privacy"
			aria-haspopup="dialog"
			aria-expanded="false"
			data-state="closed"
		>
			<span class="rbx-menu-item" aria-hidden="true">
				<span class="${ICON("shield-check", "xlarge")}"></span>
			</span>
		</button>
	</li>`

const isOpen = () => !!menu

const stateOf = (key: PrivacyKey) => states?.find((state) => state.key === key)

const load = async () => {
	const [json, subset] = await Promise.all([
		orNull(api.account.privacyOptions()),
		orNull(api.account.privacyOptionsSubset()),
	])
	const read = json || subset ? readPrivacy({ ...subset, ...json }) : []

	loadFailed = !read.length && !states

	if (read.length) {
		// A change still being saved keeps showing what was picked.
		for (const state of read) {
			if (saving.has(state.key)) {
				state.value = stateOf(state.key)?.value ?? state.value
			}
		}

		states = read
	}

	render()
}

const post = async (key: PrivacyKey, value: string): Promise<string | null> => {
	try {
		await api.account.setPrivacy({ key, value, v2: savesWithV2(key) })
		return null
	} catch (err) {
		if (!isApiError(err)) {
			throw err
		}
		return saveError(err.kind === "status" ? err.status : 0, err.data)
	}
}

const choose = async (key: PrivacyKey, value: string) => {
	const state = stateOf(key)
	expanded = null

	if (!state || saving.has(key) || state.value === value) {
		render()
		return
	}

	const previous = state.value
	state.value = value
	errors.delete(key)
	saving.add(key)
	render()

	const failed = await post(key, value)
	saving.delete(key)

	if (failed) {
		// Looked up again because a reload in the meantime replaces the list.
		const current = stateOf(key)
		if (current) {
			current.value = previous
		}
		errors.set(key, `Couldn't change it: ${failed}`)
		render()
		return
	}

	// One setting can narrow others, so Roblox's answer is read again.
	await load()
}

const rowFor = (state: PrivacyState) => {
	const open = expanded === state.key
	const busy = saving.has(state.key)
	const error = errors.get(state.key)
	const sub = state.locked ?? valueLabel(state.key, state.value) + (busy ? " · Saving" : "")

	const row = html`<div class="btr-privacy-row">
		<button
			type="button"
			class="${ITEM_CLASS} btr-privacy-setting"
			aria-expanded="${open}"
			data-key="${state.key}"
		>
			<div aria-hidden="true" class="${STATE_LAYER}"></div>
			<div class="grow-1 text-truncate-split flex flex-col gap-y-xsmall">
				<span class="foundation-web-menu-item-title text-no-wrap text-truncate-split content-emphasis"
					>${state.title}</span
				>
				<span class="text-body-medium content-muted text-truncate-end btr-privacy-value">${sub}</span>
			</div>
			<span class="${ICON("chevron-large-down")} btr-privacy-chevron" aria-hidden="true"></span>
		</button>
	</div>`

	const button = req(row, "button.btr-privacy-setting")
	button.disabled = !!state.locked || busy

	if (state.locked) {
		button.title = state.locked
	}

	if (error) {
		row.append(
			html`<div class="btr-privacy-error text-body-small content-system-alert" role="alert">
				${error}
			</div>`,
		)
	}

	if (open && !state.locked) {
		const list = html`<div
			class="btr-privacy-choices"
			role="radiogroup"
			aria-label="${state.title}"
		></div>`

		for (const choice of state.choices) {
			const selected = choice.value === state.value
			const option = html<HTMLButtonElement>`<button
				type="button"
				role="radio"
				aria-checked="${selected}"
				class="${ITEM_CLASS} btr-privacy-choice"
				data-value="${choice.value}"
			>
				<div aria-hidden="true" class="${STATE_LAYER}"></div>
				<div class="grow-1 text-truncate-split flex flex-col gap-y-xsmall">
					<span class="text-body-medium content-default text-truncate-end">${choice.label}</span>
				</div>
			</button>`

			if (selected) {
				option.append(
					html`<span class="${ICON("check")} btr-privacy-check" aria-hidden="true"></span>`,
				)
			}

			if (choice.locked) {
				option.disabled = true
				option.title = choice.locked
				req(option, ".flex-col").append(
					html`<span class="text-caption-medium content-muted text-truncate-end"
						>${choice.locked}</span
					>`,
				)
			}

			on(option, "click", () => void choose(state.key, choice.value))
			list.append(option)
		}

		row.append(list)
	}

	on(button, "click", () => {
		expanded = open ? null : state.key
		render()
		// The rows are drawn again, so focus goes to the new copy of this one.
		menu?.querySelector<HTMLElement>(`[data-key="${state.key}"]`)?.focus()
	})

	return row
}

function render(): void {
	if (!menu) {
		return
	}

	const body = req(menu, ".btr-privacy-body")
	body.replaceChildren()

	if (states) {
		for (const state of states) {
			body.append(rowFor(state))
		}
	} else if (loadFailed) {
		const retry = html`<div class="btr-privacy-note text-body-medium content-muted">
			Couldn't load your privacy settings.
			<button type="button" class="btr-privacy-retry content-link text-body-medium">Try again</button>
		</div>`
		on(req(retry, ".btr-privacy-retry"), "click", () => {
			loadFailed = false
			render()
			void load()
		})
		body.append(retry)
	} else {
		body.append(html`<div class="btr-privacy-note text-body-medium content-muted">Loading…</div>`)
	}
}

const place = () => {
	const button = item?.querySelector("button")

	if (!menu || !button) {
		return
	}

	const rect = button.getBoundingClientRect()
	menu.style.top = `${rect.bottom + MENU_GAP}px`
	menu.style.right = `${Math.max(0, document.documentElement.clientWidth - rect.right)}px`
}

const setExpanded = (open: boolean) => {
	const button = item?.querySelector("button")
	button?.setAttribute("aria-expanded", String(open))
	button?.setAttribute("data-state", open ? "open" : "closed")
}

const close = () => {
	if (menu) {
		if (menu.contains(document.activeElement)) {
			restoreFocus?.()
		}

		void exit(menu)
		menu = null
	}

	menuLayer?.abort()
	menuLayer = null
	restoreFocus = null
	expanded = null
	setExpanded(false)
}

const onOutside = (event: Event) => {
	const target = nodeOf(event.target)

	if (menu && target && !menu.contains(target) && !item?.contains(target)) {
		close()
	}
}

const open = () => {
	menu = html`<div class="${MENU_CLASS}" role="dialog" aria-label="Privacy" data-state="open">
		<div class="padding-small">
			<div class="btr-privacy-title flex flex-col gap-y-xsmall">
				<span class="text-title-medium content-emphasis">Privacy</span>
				<span class="text-caption-medium content-muted"
					>Restricting one setting can also restrict related ones, like trading</span
				>
			</div>
			<div class="btr-privacy-body"></div>
			<a class="${ITEM_CLASS} btr-privacy-all" href="https://www.roblox.com/my/account#!/privacy">
				<div aria-hidden="true" class="${STATE_LAYER}"></div>
				<div class="grow-1 text-truncate-split flex flex-col gap-y-xsmall">
					<span
						class="foundation-web-menu-item-title text-no-wrap text-truncate-split content-default"
						>All privacy settings</span
					>
				</div>
			</a>
		</div>
	</div>`

	errors.clear()
	expanded = null
	render()
	restoreFocus = rememberFocus()
	showPopup(menu, item)
	place()
	setExpanded(true)

	menuLayer = new AbortController()
	onEscape(() => {
		const button = item?.querySelector("button")
		close()
		button?.focus()
	}, menuLayer.signal)
	;(tabStops(menu)[0] ?? menu).focus({ preventScroll: true })

	// Shown at once from the last answer, then brought up to date.
	void load()
}

const BAR = "ul.navbar-right"

const attach = () => {
	// Only the bar currently on the page. Attaching to one React threw away would pull the button back in a loop.
	const list = document.querySelector<HTMLElement>(BAR)

	if (!list || !item || !SETTINGS.get(SETTING)) {
		return
	}

	// Beside the bell, where Roblox keeps its status icons.
	const before =
		list.querySelector(":scope > #navbar-stream") ??
		list.querySelector(":scope > #navbar-robux") ??
		list.querySelector(":scope > #navbar-settings")

	if (item.parentElement === list && (!before || item.nextElementSibling === before)) {
		return
	}

	if (before) {
		before.before(item)
	} else {
		list.append(item)
	}
}

const apply = () => {
	if (SETTINGS.get(SETTING)) {
		attach()
	} else {
		close()
		item?.remove()
	}
}

export const initPrivacyToggles = async (): Promise<void> => {
	const userId = await loggedInUserPromise

	if (userId <= 0) {
		return
	}

	item = buildItem()
	on(req(item, "button"), "click", () => (isOpen() ? close() : open()))

	// React can render the bar again without elements it didn't make, so the button is put back.
	watch<HTMLElement>(BAR, (list) => {
		attach()
		new MutationObserver(attach).observe(list, { childList: true })
	})

	document.addEventListener("pointerdown", onOutside, true)
	window.addEventListener("resize", place)

	SETTINGS.onChange(SETTING, apply)
}

export const privacyTogglesFeature = defineFeature({
	id: "privacyToggles",
	pages: "www",
	live: false,
	run: initPrivacyToggles,
})
