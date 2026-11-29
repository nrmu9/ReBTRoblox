import { html } from "@/core/html"
import { injectScript } from "@/core/messaging"
import { getHeadshots, getPrivateServers, type PrivateServer } from "@/feat/quickPlay/servers"

const MENU_WIDTH = 300
const EDGE = 8

const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-small height-800 padding-x-small bg-action-standard content-action-standard"

export const stateLayer = () =>
	html`<div
		aria-hidden="true"
		class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
	></div>`

let current: { menu: HTMLElement; close: () => void } | null = null

export const closeServerMenu = () => current?.close()

const note = (text: string) =>
	html`<p class="btr-qp-menu-note text-body-small content-muted margin-none">${text}</p>`

const serverRow = (server: PrivateServer, placeId: number, done: () => void) => {
	const row = html`<li class="btr-qp-server flex items-center gap-small">
		<img class="btr-qp-server-owner radius-circle bg-shift-200" alt="" />
		<div class="btr-qp-server-text flex flex-col">
			<span class="text-label-medium content-default text-truncate-end text-no-wrap"
				>${server.name || `${server.ownerName}'s server`}</span
			>
			<span class="text-caption-medium content-muted text-truncate-end text-no-wrap"
				>${server.ownerName} · ${server.players}/${server.maxPlayers}</span
			>
		</div>
		<button type="button" class="${BUTTON} btr-qp-server-join">
			<span class="text-truncate-end text-no-wrap">Join</span>
		</button>
	</li>`

	const join = row.$req("button")
	join.prepend(stateLayer())
	join.setAttribute("aria-label", `Join ${server.name || server.ownerName}`)
	join.$on("click", () => {
		injectScript.call("quickPlayJoinPrivate", placeId, server.accessCode)
		done()
	})

	return row
}

const fill = async (menu: HTMLElement, placeId: number, myId: number, isOpen: () => boolean) => {
	const body = menu.$req(".btr-qp-menu-body")
	const list = await getPrivateServers(placeId, myId)

	if (!isOpen()) {
		return
	}

	if (!list) {
		body.replaceChildren(note("Couldn't load private servers. Try again in a moment"))
		return
	}

	if (list.restricted) {
		body.replaceChildren(note("Your account can't join private servers"))
		return
	}

	if (!list.servers.length) {
		body.replaceChildren(note("No private servers you can join"))
		return
	}

	const ul = html`<ul class="btr-qp-server-list flex flex-col list-none margin-none padding-none"></ul>`
	const rows = list.servers.map((server) => serverRow(server, placeId, () => current?.close()))
	ul.append(...rows)
	body.replaceChildren(ul)

	const faces = await getHeadshots(list.servers.map((server) => server.ownerId))

	list.servers.forEach((server, index) => {
		const url = faces.get(server.ownerId)

		if (url) {
			rows[index]!.$req<HTMLImageElement>("img").src = url
		}
	})
}

/** Under the tile's buttons, starting at their left edge where there is room. */
const place = (menu: HTMLElement, anchor: HTMLElement) => {
	const rect = (anchor.parentElement ?? anchor).getBoundingClientRect()
	const width = Math.min(MENU_WIDTH, document.documentElement.clientWidth - EDGE * 2)
	const left = Math.max(EDGE, Math.min(rect.left, document.documentElement.clientWidth - width - EDGE))

	menu.style.width = `${width}px`
	menu.style.left = `${left + scrollX}px`
	menu.style.top = `${rect.bottom + EDGE / 2 + scrollY}px`
}

export const openServerMenu = (anchor: HTMLElement, placeId: number, myId: number, onClose: () => void) => {
	current?.close()

	const menu = html`<div
		class="btr-qp-menu bg-surface-100 radius-medium stroke-standard stroke-muted shadow-transient-high"
		role="dialog"
		aria-label="Private servers"
	>
		<div class="btr-qp-menu-head text-title-medium content-default">Private servers</div>
		<div class="btr-qp-menu-body">
			<p class="btr-qp-menu-note text-body-small content-muted margin-none">Loading…</p>
		</div>
	</div>`

	let open = true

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

	const onScroll = (ev: Event) => {
		if (!menu.contains(ev.target as Node)) {
			close()
		}
	}

	const close = () => {
		if (!open) {
			return
		}

		open = false
		menu.remove()
		document.removeEventListener("pointerdown", onOutside, true)
		document.removeEventListener("keydown", onKey, true)
		document.removeEventListener("scroll", onScroll, true)
		anchor.setAttribute("aria-expanded", "false")

		if (current?.menu === menu) {
			current = null
		}

		onClose()
	}

	current = { menu, close }
	anchor.setAttribute("aria-expanded", "true")
	document.body.append(menu)
	place(menu, anchor)

	document.addEventListener("pointerdown", onOutside, true)
	document.addEventListener("keydown", onKey, true)
	document.addEventListener("scroll", onScroll, true)

	void fill(menu, placeId, myId, () => open)
}
