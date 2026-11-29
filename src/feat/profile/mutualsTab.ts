import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { formatNumber } from "@/core/util"
import { MUTUALS_HASH } from "@/feat/profile/mutualFriends"
import { getHeadshots, getMutualFriendIds } from "@/feat/profile/social"
import { getPresences, getUsers, type RobloxPresence, type RobloxUser } from "@/rbx/requests"

// A Mutuals tab on someone else's friends page, after Friends, Following and
// Followers, listing the friends you have in common in cards like theirs. The
// page's own tabs are react's, so this one is kept beside them rather than
// in them: while it is open their panes are hidden by a class on the app, and
// the address says #!/mutuals without the page's router hearing of it.

/** As many cards as Roblox puts on a page of friends. */
const PAGE_SIZE = 18

const APP = "#friends-web-app"
const ACTIVE_CLASS = "btr-mutuals-active"
/** What the page's router changes an address it doesn't know to. */
const DEFAULT_HASH = "#!/friends"

const STATUS_ICONS: Record<number, string> = { 1: "icon-online", 2: "icon-game", 3: "icon-studio" }

/** A card built like the page's own friend cards. */
const card = (user: RobloxUser, headshot: string | undefined, presence: RobloxPresence | undefined) => {
	const profile = `/users/${user.id}/profile`
	const type = presence?.userPresenceType ?? 0
	const gameLink = type === 2 && presence?.rootPlaceId ? `/games/${presence.rootPlaceId}/` : ""
	const where =
		type === 0
			? "Offline"
			: presence?.lastLocation || (type === 3 ? "Studio" : type === 2 ? "In an experience" : "Online")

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
		item.$req(".avatar-card-image").append(html`<img src="${headshot}" alt="" />`)
	}

	if (STATUS_ICONS[type]) {
		item.$req(".avatar-status").append(html`<span class="${STATUS_ICONS[type]}"></span>`)
	}

	item.$req(".btr-mutual-presence").append(
		gameLink
			? html`<a class="text-link" href="${gameLink}">${where}</a>`
			: document.createTextNode(where),
	)

	return item
}

/** The pager the page puts under its own lists. */
const pager = () =>
	html`<div class="pager-holder">
		<ul class="pager">
			<li class="pager-prev">
				<button type="button" class="btn-generic-left-sm" title="Previous page">
					<span class="icon-left"></span>
				</button>
			</li>
			<li class="pager-cur"><span class="btr-mutuals-page"></span></li>
			<li class="pager-next">
				<button type="button" class="btn-generic-right-sm" title="Next page">
					<span class="icon-right"></span>
				</button>
			</li>
		</ul>
	</div>`

/** Fills the tab's pane with everyone you have in common with `userId`. */
const renderPane = async (pane: Element, me: number, userId: number) => {
	const section = html`<div class="friends-content section">
		<div>
			<div class="container-header">
				<div class="friends-subtitle"><h2>Mutual Friends</h2></div>
			</div>
		</div>
		<div class="btr-mutuals-body"><span class="spinner spinner-default"></span></div>
	</div>`

	pane.replaceChildren(section)

	const ids = await getMutualFriendIds(me, userId)
	const body = section.$req(".btr-mutuals-body")

	if (!ids?.length) {
		body.replaceChildren(
			html`<div class="section-content-off">
				${ids ? "You have no friends in common" : "Couldn't load your friends in common"}
			</div>`,
		)
		return
	}

	section.$req("h2").textContent = `Mutual Friends (${formatNumber(ids.length)})`

	const [users, headshots, presences] = await Promise.all([
		getUsers(ids),
		getHeadshots(ids, "150x150"),
		getPresences(ids),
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
	const controls = pages > 1 ? pager() : null
	let page = 0

	const show = (index: number) => {
		page = Math.max(0, Math.min(pages - 1, index))
		list.replaceChildren(...cards.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE))

		if (controls) {
			controls.$req(".btr-mutuals-page").textContent = String(page + 1)
			controls.$req<HTMLButtonElement>(".pager-prev button").disabled = page === 0
			controls.$req<HTMLButtonElement>(".pager-next button").disabled = page === pages - 1
		}
	}

	if (controls) {
		controls.$req(".pager-prev button").$on("click", () => show(page - 1))
		controls.$req(".pager-next button").$on("click", () => show(page + 1))
		section.after(controls)
	}

	show(0)
}

/**
 * Adds the Mutuals tab to `userId`'s friends page. It opens straight away when
 * the page was opened at #!/mutuals, as the mutual count on profiles links.
 */
export const initMutualsTab = (me: number, userId: number): void => {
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

	watch(`${APP} ul.nav.nav-tabs`, (nav) => {
		const content = nav.closest(APP)?.querySelector(".rbx-tab-content")

		if (!content || nav.querySelector(".btr-mutuals-heading")) {
			return
		}

		const tab = html`<li id="mutuals" role="tab" class="subtract-item rbx-tab btr-mutuals-tab">
			<a class="rbx-tab-heading btr-mutuals-heading" href="${MUTUALS_HASH}">
				<span class="text-lead">Mutuals</span><span class="rbx-tab-subtitle"></span>
			</a>
		</li>`

		heading = tab.$req(".btr-mutuals-heading")
		heading.$on("click", (ev: Event) => {
			ev.preventDefault()
			open()
		})

		// Before the page's own handler, so its tab opens with this one closed.
		nav.addEventListener(
			"click",
			(ev) => {
				const clicked = (ev.target as Element | null)?.closest?.(".rbx-tab-heading")

				if (clicked && clicked !== heading) {
					close()
				}
			},
			true,
		)

		nav.append(tab)
		new MutationObserver(() => {
			// Kept last when react redraws its tabs.
			if (nav.lastElementChild !== tab) {
				nav.append(tab)
			}
			keepOthersClosed(nav)
		}).observe(nav, { childList: true, subtree: true, attributeFilter: ["class"] })

		pane = html`<div class="subtract-item tab-pane btr-mutuals-pane"></div>`
		rendered = false
		content.append(pane)

		if (active || openOnLoad) {
			openOnLoad = false
			open()
		}
	})

	// The page's router sends an address it doesn't know to Friends, and
	// fetches that tab's list again each time, so the address is left as it
	// wants it: Friends while this tab is open. Going to any other tab closes it.
	window.addEventListener("hashchange", () => {
		if (location.hash === MUTUALS_HASH) {
			open()
		} else if (location.hash !== DEFAULT_HASH) {
			close()
		}
	})
}
