import { watch } from "@/core/watch"
import { html } from "@/core/html"
import { injectScript } from "@/core/messaging"
import { isId } from "@/core/pageInput"
import { toastArea } from "@/feat/toasts"
import { getVipServer, newLink, setFriendsAllowed, type VipServer } from "@/feat/servers/vipServers"

const OWN_ROW = "[data-btr-private-server-owner='true']"
const MENU_GAP = 4
const EDGE = 8
const FEEDBACK_TIME = 2000
const TOAST_TIME = 6000

const STATE_LAYER =
	"absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
const ICON_BUTTON =
	"foundation-web-icon-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center padding-none stroke-none select-none size-800 radius-medium bg-action-standard"
const MENU_CLASS =
	"btr-ps-menu foundation-web-menu bg-surface-100 stroke-standard stroke-default shadow-transient-high radius-large"
const ITEM_CLASS =
	"relative clip group/interactable focus-visible:outline-focus disabled:outline-none foundation-web-menu-item flex items-center content-default cursor-pointer stroke-none bg-none text-align-x-left width-full text-body-medium padding-x-large padding-y-medium gap-x-large radius-medium"
const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-medium height-1000 padding-x-medium"

let current: { close: () => void } | null = null

const confirmNewLink = (): Promise<boolean> =>
	new Promise((resolve) => {
		const overlay = html`<div
			class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop"
			data-state="open"
		>
			<div
				role="alertdialog"
				aria-modal="true"
				aria-labelledby="btr-ps-confirm-title"
				aria-describedby="btr-ps-confirm-body"
				class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-ps-confirm"
				data-size="Small"
				tabindex="-1"
			>
				<div class="padding-x-xlarge padding-top-xlarge padding-bottom-large flex flex-col gap-small">
					<h2 id="btr-ps-confirm-title" class="text-heading-small margin-none">Make a new link?</h2>
					<p id="btr-ps-confirm-body" class="text-body-medium content-default margin-none">
						The old one stops working.
					</p>
				</div>
				<div class="padding-x-xlarge padding-bottom-xlarge flex flex-row gap-small">
					<button
						type="button"
						class="${BUTTON} bg-action-standard content-action-standard flex-1 btr-ps-cancel"
					>
						<span class="text-truncate-end text-no-wrap">Cancel</span>
					</button>
					<button
						type="button"
						class="${BUTTON} bg-action-emphasis content-action-emphasis flex-1 btr-ps-confirm-yes"
					>
						<span class="text-truncate-end text-no-wrap">Make new link</span>
					</button>
				</div>
			</div>
		</div>`

		for (const button of overlay.$findAll("button")) {
			button.prepend(html`<div aria-hidden="true" class="${STATE_LAYER}"></div>`)
		}

		const close = (answer: boolean) => {
			document.removeEventListener("keydown", onKey, true)
			overlay.remove()
			resolve(answer)
		}

		const onKey = (ev: KeyboardEvent) => {
			if (ev.key === "Escape") {
				ev.stopPropagation()
				close(false)
			}
		}

		overlay.$on("click", (ev: MouseEvent) => ev.target === overlay && close(false))
		overlay.$req(".btr-ps-cancel").$on("click", () => close(false))
		overlay.$req(".btr-ps-confirm-yes").$on("click", () => close(true))
		document.addEventListener("keydown", onKey, true)
		document.body.append(overlay)
		overlay.$req<HTMLButtonElement>(".btr-ps-cancel").focus()
	})

const menuItem = (label: string) =>
	html<HTMLButtonElement>`<button type="button" class="${ITEM_CLASS}">
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<span class="grow-1 foundation-web-menu-item-title text-no-wrap text-truncate-end">${label}</span>
	</button>`

const flash = (item: HTMLButtonElement, text: string) => {
	const title = item.$req(".foundation-web-menu-item-title")
	const before = title.dataset.label ?? title.textContent ?? ""
	title.dataset.label = before
	title.textContent = text
	setTimeout(() => (title.textContent = before), FEEDBACK_TIME)
}

const buildMenu = (serverId: number) => {
	const menu = html`<div class="${MENU_CLASS}" role="menu" aria-label="Private server">
		<div class="padding-small flex flex-col">
			<p class="btr-ps-note text-body-small content-muted margin-none">Loading…</p>
			<p class="btr-ps-error text-body-small content-system-alert margin-none" role="alert" hidden></p>
		</div>
	</div>`

	const body = menu.firstElementChild!
	const note = menu.$req(".btr-ps-note")
	const error = menu.$req(".btr-ps-error")

	const copy = menuItem("Copy link")
	const regenerate = menuItem("Make a new link")
	const friends = html<HTMLButtonElement>`<button
		type="button"
		class="${ITEM_CLASS} btr-ps-friends"
		role="menuitemcheckbox"
	>
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<span class="grow-1 foundation-web-menu-item-title text-no-wrap text-truncate-end"
			>Friends allowed</span
		>
		<span class="btr-ps-switch" aria-hidden="true"><span class="btr-ps-switch-thumb"></span></span>
	</button>`

	copy.setAttribute("role", "menuitem")
	regenerate.setAttribute("role", "menuitem")
	body.prepend(copy, regenerate, friends)

	const showError = (text: string) => {
		error.textContent = text
		error.hidden = !text
	}

	const render = (server: VipServer | null) => {
		note.hidden = !!server?.usable
		note.textContent = !server
			? "Couldn't load this server. Try again in a moment."
			: "This server isn't active, so its link can't change."

		copy.disabled = !server?.link
		regenerate.disabled = !server?.usable
		friends.disabled = !server?.usable
		friends.setAttribute("aria-checked", String(!!server?.friendsAllowed))
		friends.classList.toggle("btr-ps-on", !!server?.friendsAllowed)
	}

	for (const item of [copy, regenerate, friends]) {
		item.disabled = true
	}

	void getVipServer(serverId).then(render)

	copy.$on("click", async () => {
		const server = await getVipServer(serverId)

		try {
			await navigator.clipboard.writeText(server?.link ?? "")
			flash(copy, server?.link ? "Copied" : "No link yet")
		} catch {
			flash(copy, "Couldn't copy")
		}
	})

	regenerate.$on("click", async () => {
		closeMenu()

		if (!(await confirmNewLink())) {
			return
		}

		const result = await newLink(serverId)
		toast(result.ok ? "Made a new link. The old one no longer works." : result.error, !result.ok)
	})

	friends.$on("click", async () => {
		const allowed = friends.getAttribute("aria-checked") !== "true"
		showError("")
		friends.disabled = true
		// Shown at once; put back if Roblox refuses.
		friends.setAttribute("aria-checked", String(allowed))
		friends.classList.toggle("btr-ps-on", allowed)

		const result = await setFriendsAllowed(serverId, allowed)

		if (!result.ok) {
			showError(result.error)
		}

		render(await getVipServer(serverId))
	})

	return menu
}

const toast = (text: string, failed = false) => {
	const box = html`<div
		class="btr-ps-toast bg-surface-100 radius-large stroke-standard stroke-muted shadow-transient-high padding-medium text-body-medium"
		role="status"
	>
		${text}
	</div>`

	box.classList.toggle("content-system-alert", failed)
	toastArea().append(box)
	setTimeout(() => box.remove(), TOAST_TIME)
}

const closeMenu = () => current?.close()

const openMenu = (anchor: HTMLButtonElement, serverId: number) => {
	closeMenu()

	const menu = buildMenu(serverId)

	const place = () => {
		const rect = anchor.getBoundingClientRect()
		const width = menu.offsetWidth
		menu.style.left = `${Math.max(EDGE, Math.min(rect.right - width, innerWidth - width - EDGE))}px`
		menu.style.top = `${rect.bottom + MENU_GAP}px`
	}

	const onOutside = (ev: PointerEvent) => {
		if (!menu.contains(ev.target as Node) && !anchor.contains(ev.target as Node)) {
			close()
		}
	}

	const onKey = (ev: KeyboardEvent) => {
		if (ev.key === "Escape") {
			close()
			anchor.focus()
		}
	}

	const onScroll = (ev: Event) => !menu.contains(ev.target as Node) && close()

	const close = () => {
		menu.remove()
		anchor.setAttribute("aria-expanded", "false")
		document.removeEventListener("pointerdown", onOutside, true)
		document.removeEventListener("keydown", onKey, true)
		document.removeEventListener("scroll", onScroll, true)
		current = null
	}

	current = { close }
	anchor.setAttribute("aria-expanded", "true")
	document.body.append(menu)
	place()
	document.addEventListener("pointerdown", onOutside, true)
	document.addEventListener("keydown", onKey, true)
	document.addEventListener("scroll", onScroll, true)
}

const moreButton = (row: HTMLElement) => {
	const button = html<HTMLButtonElement>`<button
		type="button"
		class="${ICON_BUTTON} btr-ps-more"
		aria-label="More options"
		title="More options"
		aria-haspopup="menu"
		aria-expanded="false"
	>
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<span class="icon icon-regular-three-dots-horizontal size-500 content-action-standard"></span>
	</button>`

	button.$on("click", (ev: MouseEvent) => {
		ev.preventDefault()
		ev.stopPropagation()

		// Read at the click: React may hand the row to another server.
		const id = Number(row.dataset.btrPrivateServerId)

		if (current && button.getAttribute("aria-expanded") === "true") {
			closeMenu()
		} else if (isId(id) && row.dataset.btrPrivateServerOwner === "true") {
			openMenu(button, id)
		}
	})

	return button
}

export const initPrivateServerTools = (signal: AbortSignal) => {
	watch(
		OWN_ROW,
		(row) => {
			const actions = row.lastElementChild

			if (actions && actions !== row.firstElementChild && !actions.querySelector(".btr-ps-more")) {
				// Beside Roblox's Configure button, before Join.
				actions.lastElementChild?.before(moreButton(row as HTMLElement))
			}
		},
		{ signal },
	)

	signal.addEventListener("abort", closeMenu, { once: true })
}

let watchingCreation = false

/** Roblox makes new servers friends-only off; this turns it on, after the purchase went through. */
export const allowFriendsOnNewServers = () => {
	if (watchingCreation) {
		return
	}

	watchingCreation = true
	injectScript.call("watchPrivateServerCreation")

	injectScript.listen("privateServerCreated", async (vipServerId) => {
		if (!isId(vipServerId)) {
			return
		}

		const result = await setFriendsAllowed(vipServerId, true)
		toast(
			result.ok
				? "Friends can now join your new private server."
				: `Couldn't allow friends on your new server. ${result.error}`,
			!result.ok,
		)
	})
}
