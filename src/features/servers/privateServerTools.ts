import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { pageEvent } from "@/platform/pageEvents"
import { asId } from "@/api/check"
import { isId } from "@/platform/pageInput"
import { getVipServer, newLink, setFriendsAllowed, type VipServer } from "@/features/servers/vipServers"
import { iconButton } from "@/ui/button"
import { confirm } from "@/ui/dialog"
import { closeMenu, menu, menuItem } from "@/ui/menu"
import { toast as showToast } from "@/ui/toast"
import { on } from "@/dom/events"
import { req } from "@/dom/query"

const OWN_ROW = "[data-btr-private-server-owner='true']"
const FEEDBACK_TIME = 2000
const TOAST_TIME = 6000

const confirmNewLink = (): Promise<boolean> =>
	confirm({ title: "Make a new link?", text: "The old one stops working.", confirm: "Make new link" })

const flash = (item: HTMLButtonElement, text: string) => {
	const title = req(item, ".foundation-web-menu-item-title")
	const before = title.dataset["label"] ?? title.textContent ?? ""
	title.dataset["label"] = before
	title.textContent = text
	setTimeout(() => (title.textContent = before), FEEDBACK_TIME)
}

const buildItems = (serverId: number) => {
	const note = html`<p class="btr-ps-note text-body-small content-muted margin-none">Loading…</p>`
	const error = html`<p
		class="btr-ps-error text-body-small content-system-alert margin-none"
		role="alert"
		hidden
	></p>`

	const copy = menuItem({ label: "Copy link" })
	const regenerate = menuItem({ label: "Make a new link" })
	const friends = menuItem({
		label: "Friends allowed",
		role: "menuitemcheckbox",
		className: "btr-ps-friends",
	})
	friends.append(
		html`<span class="btr-ps-switch" aria-hidden="true"><span class="btr-ps-switch-thumb"></span></span>`,
	)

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

	on(copy, "click", async () => {
		const server = await getVipServer(serverId)

		try {
			await navigator.clipboard.writeText(server?.link ?? "")
			flash(copy, server?.link ? "Copied" : "No link yet")
		} catch {
			flash(copy, "Couldn't copy")
		}
	})

	on(regenerate, "click", async () => {
		closeMenu()

		if (!(await confirmNewLink())) {
			return
		}

		const result = await newLink(serverId)
		toast(result.ok ? "Made a new link. The old one no longer works." : result.error, !result.ok)
	})

	on(friends, "click", async () => {
		const allowed = friends.getAttribute("aria-checked") !== "true"
		showError("")
		friends.disabled = true
		// Shown at once and put back if Roblox refuses.
		friends.setAttribute("aria-checked", String(allowed))
		friends.classList.toggle("btr-ps-on", allowed)

		const result = await setFriendsAllowed(serverId, allowed)

		if (!result.ok) {
			showError(result.error)
		}

		render(await getVipServer(serverId))
	})

	return [copy, regenerate, friends, note, error]
}

const toast = (text: string, failed = false) =>
	showToast({ text, tone: failed ? "alert" : "default", duration: TOAST_TIME, dismissible: false })

const moreButton = (row: HTMLElement) => {
	const button = iconButton({
		icon: "regular-three-dots-horizontal",
		label: "More options",
		size: "small",
		className: "btr-ps-more",
	})
	button.setAttribute("aria-haspopup", "menu")
	button.setAttribute("aria-expanded", "false")

	on(button, "click", (ev: MouseEvent) => {
		ev.preventDefault()
		ev.stopPropagation()

		// Read at click time because React may hand the row to another server.
		const id = Number(row.dataset["btrPrivateServerId"])

		if (button.getAttribute("aria-expanded") === "true") {
			closeMenu()
		} else if (isId(id) && row.dataset["btrPrivateServerOwner"] === "true") {
			menu(button, buildItems(id), { label: "Private server", className: "btr-ps-menu" })
		}
	})

	return button
}

export const initPrivateServerTools = (signal: AbortSignal) => {
	watch(
		OWN_ROW,
		(row) => {
			const actions = row.lastElementChild

			if (
				row instanceof HTMLElement &&
				actions &&
				actions !== row.firstElementChild &&
				!actions.querySelector(".btr-ps-more")
			) {
				// Beside Roblox's Configure button, before Join.
				actions.lastElementChild?.before(moreButton(row))
			}
		},
		{ signal, late: true },
	)

	signal.addEventListener("abort", closeMenu, { once: true })
}

const privateServerCreatedEvent = pageEvent("privateServerCreated", asId)

let watchingCreation = false

/** Roblox makes new servers with Friends Allowed off. This turns it on once the purchase goes through. */
export const allowFriendsOnNewServers = () => {
	if (watchingCreation) {
		return
	}

	watchingCreation = true
	injectScript.call("watchPrivateServerCreation")

	injectScript.listen(privateServerCreatedEvent, async (vipServerId) => {
		const result = await setFriendsAllowed(vipServerId, true)
		toast(
			result.ok
				? "Friends can now join your new private server."
				: `Couldn't allow friends on your new server. ${result.error}`,
			!result.ok,
		)
	})
}

export const privateServerToolsFeature = defineFeature({
	id: "privateServerTools",
	settings: ["gamedetails.enabled", "gamedetails.privateServerTools"],
	pages: "gamedetails",
	live: false,
	run: (ctx) => initPrivateServerTools(ctx.signal),
})

export const autoFriendsAllowedFeature = defineFeature({
	id: "autoFriendsAllowed",
	settings: ["gamedetails.enabled", "gamedetails.autoFriendsAllowed"],
	pages: "gamedetails",
	// Its listener stays for the rest of the document.
	live: false,
	run: () => allowFriendsOnNewServers(),
})
