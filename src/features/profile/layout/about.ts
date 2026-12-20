import { expectFound } from "@/dev/health"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { formatNumber } from "@/util"
import { componentOf, profileSent, waitForComponent, type ProfileJson } from "@/features/profile/profileData"
import { sumVisits } from "@/features/social/parse"
import type { ListedGame } from "@/api/endpoints/games"
import type { ProfileComponents } from "@/api/endpoints/profiles"
import type { Layout } from "@/features/profile/layout/types"
import { api, orNull } from "@/api"
import { showJoinDate } from "@/features/profile/joinDate"
import { req, find } from "@/dom/query"
import { on } from "@/dom/events"
import { EMPTY_NOTE } from "@/features/profile/layout/template"
import { stateLayer } from "@/ui/stateLayer"
import { hiddenFriendsNote, keptOf, savedOn } from "@/features/activity/keptView"
import { friendListHidden } from "@/api/helpers"
import { loggedInUserPromise } from "@/runtime/user"
import type { KeptProfile } from "@/features/activity/state"

// Roblox's small icon button, as a link.
const SOCIAL_LINK =
	"relative clip group/interactable focus-visible:outline-focus flex items-center justify-center size-800 radius-medium bg-action-standard"

/** How long the page usually takes to send About. After that it's fetched. */
const ABOUT_WAIT = 4000

// A profile that blocked you leaves About out of everything it sends, so it's asked directly.
const loadAbout = ({ userId, profileId }: Layout): Promise<ProfileJson | null> =>
	waitForComponent(profileId, "About", { timeout: ABOUT_WAIT }).then(
		(json) =>
			json ??
			(expectFound("About sent by the page", null),
			orNull(api.profiles.components({ userId, components: ["About", "Actions"] }))),
	)

/** Roblox's own "more" under a bio, for text taller than its box. */
export const addShowMore = (desc: HTMLElement): void => {
	if (desc.scrollHeight <= desc.offsetHeight) {
		return
	}

	const descToggle = html`<button
		type="button"
		class="btr-toggle-description text-body-medium content-default"
	>
		Show More
	</button>`
	desc.after(descToggle)

	on(descToggle, "click", () => {
		const parent = desc.parentElement
		if (!parent) {
			return
		}

		const expanded = !parent.classList.contains("expanded")
		parent.classList.toggle("expanded", expanded)

		descToggle.textContent = expanded ? "Show Less" : "Show More"
	})
}

/** Roblox's menu shows who blocked. It has Unblock when you did and only Block when they did. */
const markBlocked = (layout: Layout, json: ProfileJson | null) => {
	const about = componentOf(json, "About")
	const actions = componentOf(json, "Actions") ?? componentOf(profileSent(layout.profileId), "Actions")
	const canUnblock = actions?.contextual.includes("Unblock") === true
	const cannotAdd = actions?.buttons.some((button) => button.type === "CannotAddFriend") === true

	if (canUnblock) {
		document.body.dataset["btrBlocked"] = "them"
	} else if (json && !about && cannotAdd) {
		document.body.dataset["btrBlocked"] = "you"
	}
}

const showDescription = ({ ctx, root }: Layout, json: ProfileJson | null) => {
	const about = componentOf(json, "About")
	const descText = about?.description
	const desc = req(root, ".btr-profile-description-content")

	if (!descText) {
		desc.replaceChildren(
			html`<div class="${EMPTY_NOTE}">
				${about ? "No bio yet" : json ? "Hidden from you" : "Couldn't load the bio"}
			</div>`,
		)
		return
	}

	desc.textContent = descText

	// Linked as Roblox's own layout does, so its Roblox links can show what they point to.
	if (ctx.settings.isOn("general.richLinks")) {
		desc.dataset["btrLinkify"] = "profile"
		injectScript.call("linkify", `[data-btr-linkify="profile"]`)
	}

	addShowMore(desc)
}

type About = ProfileComponents["About"]

const showSocialLinks = ({ root }: Layout, about: About) => {
	for (const [key, entry] of Object.entries(about?.socialLinks ?? {})) {
		const link = html<HTMLAnchorElement>`<a class="btr-social-link ${SOCIAL_LINK}" href=${entry.url}
			><span
				class="icon icon-regular-${key === "x" ? "twitter" : key} size-500 content-action-standard"
			></span
		></a>`
		link.prepend(stateLayer())
		req(root, ".btr-profile-social-links").append(link)
	}
}

const showNameHistory = ({ root }: Layout, names: readonly string[], savedAt?: number) => {
	if (!names.length) {
		return
	}

	const saved = savedAt === undefined ? "" : `Saved ${savedOn(savedAt)}, not shown on Roblox now`
	const history = req(root, ".btr-name-history")
	req(history, ".btr-name-history-tip").textContent = [saved, ...names].filter(Boolean).join("\n")
	history.setAttribute("aria-label", `Previous usernames${saved && `, ${saved}`}: ${names.join(", ")}`)
	history.style.display = ""
}

/** What Roblox hides or no longer shows, from the copy saved when it did. */
const showSaved = (layout: Layout, about: NonNullable<About>, kept: KeptProfile | null) => {
	if (kept?.bio && !about.description) {
		const desc = req(layout.root, ".btr-profile-description-content")
		const text = html`<div class="btr-kept-bio"></div>`
		text.textContent = kept.bio.text
		desc.replaceChildren(
			html`<div class="${EMPTY_NOTE}">Not shown on Roblox now. Saved ${savedOn(kept.bio.at)}</div>`,
			text,
		)
		addShowMore(desc)
	}

	if (kept?.names && !about.nameHistory.length) {
		showNameHistory(layout, kept.names.list, kept.names.at)
	}
}

/** Roblox leaves the section out for a hidden list. */
const showHiddenFriends = async (layout: Layout, placeholder: HTMLElement) => {
	if ((await loggedInUserPromise) === layout.userId || !(await friendListHidden(layout.userId))) {
		return
	}

	const note = await hiddenFriendsNote(layout.userId, EMPTY_NOTE)
	const body = find(placeholder, ":scope > :last-child")

	if (body && document.contains(placeholder)) {
		body.replaceChildren(note)
		placeholder.style.display = ""
	}
}

/** The bio, links, name history and stats. The place visits add up their public games. */
export const fillAbout = (layout: Layout, games: Promise<readonly ListedGame[] | null>): void => {
	const { root, platform } = layout

	void loadAbout(layout).then((json) => {
		if (!document.contains(platform)) {
			return
		}

		const about = componentOf(json, "About")

		markBlocked(layout, json)
		showDescription(layout, json)
		showSocialLinks(layout, about)

		req(root, ".btr-profile-stats").style.display = ""
		showNameHistory(layout, about?.nameHistory ?? [])

		// Only a loaded About can tell what Roblox hides.
		if (about && (!about.description || !about.nameHistory.length)) {
			void keptOf(layout.userId).then((kept) => {
				if (document.contains(platform)) {
					showSaved(layout, about, kept)
				}
			})
		}

		const joinDate = about?.joinDateTime
		if (joinDate !== undefined) {
			showJoinDate(req(root, ".btr-stats-joindate"), new Date(joinDate))
		}

		void games.then((list) => {
			if (list) {
				req(root, ".btr-stats-placevisits").textContent = formatNumber(sumVisits(list))
			}
		})

		const friendsPlaceholder = find(root, ".placeholder-friends")
		if (friendsPlaceholder) {
			friendsPlaceholder.style.display = "none"
			void showHiddenFriends(layout, friendsPlaceholder)
		}
	})
}
