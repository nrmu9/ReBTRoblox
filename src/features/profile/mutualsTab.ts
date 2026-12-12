import { defineFeature } from "@/runtime/define"
import { observe, watch } from "@/dom/watch"
import { friendsViewer } from "@/features/profile/viewer"
import { html } from "@/dom/html"
import { formatNumber } from "@/util"
import { MUTUALS_HASH } from "@/features/profile/mutualFriends"
import { getHeadshots, getMutualFriendIds, savedMutualIds } from "@/features/profile/social"
import { friendListHidden } from "@/api/helpers"
import { savedOn } from "@/features/activity/keptView"
import { robloxPager } from "@/ui/legacyPager"
import { presence, users as userCache } from "@/api/cache"
import type { RobloxPresence, RobloxUser } from "@/api/helpers"
import { on } from "@/dom/events"
import { closestTo, req } from "@/dom/query"
import { Presence } from "@/api/enums"
import type { UserId } from "@/api/ids"

// Kept beside React's own tabs. A class on the app hides their panes while this one is open.

/** As many cards as Roblox puts on a page of friends. */
const PAGE_SIZE = 18

const APP = "#friends-web-app"
const ACTIVE_CLASS = "btr-mutuals-active"
/** What the page's router changes an address it doesn't know to. */
const DEFAULT_HASH = "#!/friends"

const STATUS_ICONS: Record<number, string> = {
	[Presence.Online]: "icon-online",
	[Presence.InGame]: "icon-game",
	[Presence.InStudio]: "icon-studio",
}

const card = (user: RobloxUser, headshot: string | undefined, presence: RobloxPresence | undefined) => {
	const profile = `/users/${user.id}/profile`
	const type = presence?.userPresenceType ?? Presence.Offline
	const gameLink =
		type === Presence.InGame && presence?.rootPlaceId ? `/games/${presence.rootPlaceId}/` : ""
	const where =
		type === Presence.Offline
			? "Offline"
			: presence?.lastLocation ||
				(type === Presence.InStudio
					? "Studio"
					: type === Presence.InGame
						? "In an experience"
						: "Online")

	const item = html`<li id="${user.id}" class="list-item avatar-card">
		<div class="avatar-card-container">
			<div class="avatar-card-content">
				<div class="avatar avatar-card-fullbody">
					<a href="${profile}" class="avatar-card-link">
						<span class="thumbnail-2d-container avatar-card-image"></span>
					</a>
					<div class="avatar-status"></div>
				</div>
				<div class="avatar-card-caption">
					<span>
						<div class="avatar-name-container">
							<a href="${profile}" class="text-overflow avatar-name">${user.displayName}</a>
						</div>
						<div class="avatar-card-label">@${user.name}</div>
						<div class="avatar-card-label btr-mutual-presence"></div>
					</span>
				</div>
			</div>
		</div>
	</li>`

	if (headshot) {
		req(item, ".avatar-card-image").append(html`<img src="${headshot}" alt="" />`)
	}

	if (STATUS_ICONS[type]) {
		req(item, ".avatar-status").append(html`<span class="${STATUS_ICONS[type]}"></span>`)
	}

	req(item, ".btr-mutual-presence").append(
		gameLink
			? html`<a class="text-link" href="${gameLink}">${where}</a>`
			: document.createTextNode(where),
	)

	return item
}

const renderPane = async (pane: Element, me: UserId, userId: UserId) => {
	const section = html`<div class="friends-content section">
		<div>
			<div class="container-header">
				<div class="friends-subtitle"><h2>Mutual Friends</h2></div>
			</div>
		</div>
		<div class="btr-mutuals-body"><span class="spinner spinner-default"></span></div>
	</div>`

	pane.replaceChildren(section)

	const body = req(section, ".btr-mutuals-body")
	let ids = await getMutualFriendIds(me, userId)
	let note = ids ? "You have no friends in common" : "Couldn't load your friends in common"
	let savedAt: number | null = null

	// Roblox's insights list no mutuals for a hidden list, which reads as none in common.
	if (!ids?.length && (await friendListHidden(userId))) {
		const saved = await savedMutualIds(me, userId)
		ids = saved?.ids ?? null
		savedAt = saved?.at ?? null
		note = saved
			? `Their friend list is hidden. You had no friends in common on ${savedOn(saved.at)}`
			: "Their friend list is hidden, so friends in common can't be found"
	}

	if (!ids?.length) {
		body.replaceChildren(html`<div class="section-content-off">${note}</div>`)
		return
	}

	req(section, "h2").textContent = `Mutual Friends (${formatNumber(ids.length)})`

	if (savedAt !== null) {
		req(section, ".friends-subtitle").after(
			html`<div class="text-body-medium content-muted">
				Their friend list is hidden. These are from the copy saved ${savedOn(savedAt)}
			</div>`,
		)
	}

	const [users, headshots, presences] = await Promise.all([
		userCache.list(ids),
		getHeadshots(ids, "150x150"),
		presence.list(ids),
	])

	const byId = new Map(users.map((user) => [user.id, user]))
	const presenceOf = new Map(presences.map((presence) => [presence.userId, presence]))
	const cards = ids.flatMap((id) => {
		const user = byId.get(id)
		return user ? [card(user, headshots.get(id), presenceOf.get(id))] : []
	})

	const list = html`<ul class="hlist avatar-cards"></ul>`
	body.replaceChildren(list)

	const pages = Math.ceil(cards.length / PAGE_SIZE)
	const show = (page: number) =>
		list.replaceChildren(...cards.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE))

	if (pages > 1) {
		section.after(robloxPager({ pages, show }))
	} else {
		show(1)
	}
}

export const initMutualsTab = (me: UserId, userId: UserId, signal: AbortSignal): void => {
	// Read now, before the page's router replaces an address it doesn't know.
	let openOnLoad = location.hash === MUTUALS_HASH
	let active = false
	let rendered = false
	let heading: HTMLElement | null = null
	let pane: HTMLElement | null = null
	/** The page's own tab that was open, kept looking closed while this one is. */
	let hidden: Element | null = null

	const app = () => document.querySelector(APP)

	const keepOthersClosed = (nav: Element) => {
		if (!active) {
			return
		}

		nav.querySelectorAll(".rbx-tab-heading.active:not(.btr-mutuals-heading)").forEach((other) => {
			hidden = other
			other.classList.remove("active")
			other.removeAttribute("aria-current")
		})
	}

	const open = () => {
		if (!heading || !pane) {
			return
		}

		active = true
		heading.classList.add("active")
		heading.setAttribute("aria-current", "page")
		app()?.classList.add(ACTIVE_CLASS)

		const nav = heading.closest("ul")
		if (nav) {
			keepOthersClosed(nav)
		}

		if (!rendered) {
			rendered = true
			void renderPane(pane, me, userId)
		}
	}

	const close = () => {
		if (!active) {
			return
		}

		active = false
		heading?.classList.remove("active")
		heading?.removeAttribute("aria-current")
		app()?.classList.remove(ACTIVE_CLASS)
		hidden?.classList.add("active")
		hidden?.setAttribute("aria-current", "page")
		hidden = null
	}

	watch(
		`${APP} ul.nav.nav-tabs`,
		(nav) => {
			const content = nav.closest(APP)?.querySelector(".rbx-tab-content")

			if (!content || nav.querySelector(".btr-mutuals-heading")) {
				return
			}

			const tab = html`<li id="mutuals" role="tab" class="subtract-item rbx-tab btr-mutuals-tab">
				<a class="rbx-tab-heading btr-mutuals-heading" href="${MUTUALS_HASH}">
					<span class="text-lead">Mutuals</span><span class="rbx-tab-subtitle"></span>
				</a>
			</li>`

			heading = req(tab, ".btr-mutuals-heading")
			on(heading, "click", (ev: Event) => {
				ev.preventDefault()
				open()
			})

			// Before the page's own handler, so its tab opens with this one closed.
			nav.addEventListener(
				"click",
				(ev) => {
					const clicked = closestTo(ev.target, ".rbx-tab-heading")

					if (clicked && clicked !== heading) {
						close()
					}
				},
				{ capture: true, signal },
			)

			nav.append(tab)
			observe(
				nav,
				{ childList: true, subtree: true, attributeFilter: ["class"] },
				() => {
					// Kept last when react redraws its tabs.
					if (nav.lastElementChild !== tab) {
						nav.append(tab)
					}
					keepOthersClosed(nav)
				},
				{ signal },
			)

			pane = html`<div class="subtract-item tab-pane btr-mutuals-pane"></div>`
			rendered = false
			content.append(pane)

			if (active || openOnLoad) {
				openOnLoad = false
				open()
			}
		},
		{ signal },
	)

	// The router sends unknown addresses to Friends and refetches it, so the hash stays Friends here.
	window.addEventListener(
		"hashchange",
		() => {
			if (location.hash === MUTUALS_HASH) {
				open()
			} else if (location.hash !== DEFAULT_HASH) {
				close()
			}
		},
		{ signal },
	)
}

export const mutualsTabFeature = defineFeature({
	id: "mutualsTab",
	settings: "profile.mutualFriends",
	pages: "friends",
	live: false,
	async run(ctx) {
		const viewer = await friendsViewer(ctx)

		if (viewer && !viewer.own) {
			initMutualsTab(viewer.me, viewer.userId, ctx.signal)
		}
	},
})
