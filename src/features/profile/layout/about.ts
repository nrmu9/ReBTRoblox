import { expectFound } from "@/dev/health"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { delay, formatNumber } from "@/util"
import { componentOf, profileSent, waitForComponent, type ProfileJson } from "@/features/profile/profileData"
import { field } from "@/api/check"
import { sumVisits } from "@/features/social/parse"
import type { Layout } from "@/features/profile/layout/types"
import { api, orNull } from "@/api"
import { dateFormat } from "@/util/date"
import { req, find } from "@/dom/query"
import { on } from "@/dom/events"

/** How long the page usually takes to send About; after that, it's asked for. */
const ABOUT_WAIT = 4000

// A profile that blocked you leaves About out of everything it sends, so it's asked directly.
const loadAbout = ({ userId, profileId }: Layout): Promise<ProfileJson | null> =>
	Promise.race([
		waitForComponent(profileId, "About"),
		delay(ABOUT_WAIT).then(() => {
			// Settled already when the page sent it, so it is not asked for again.
			const sent = expectFound("About sent by the page", componentOf(profileSent(profileId), "About"))
			return sent
				? (profileSent(profileId) ?? null)
				: orNull(api.profiles.components({ userId, components: ["About", "Actions"] }))
		}),
	])

const addShowMore = (desc: HTMLElement) => {
	if (desc.scrollHeight <= desc.offsetHeight) {
		return
	}

	const descToggle = html`<span class="btr-toggle-description">Show More</span>`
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

/** Roblox's menu shows who blocked: Unblock when you did, only Block when they did. */
const markBlocked = (layout: Layout, json: ProfileJson | null) => {
	const about = componentOf(json, "About")
	const actions = componentOf(json, "Actions") ?? componentOf(profileSent(layout.profileId), "Actions")
	const contextual = field(actions, "contextual")
	const buttons = field(actions, "buttons")
	const canUnblock = Array.isArray(contextual) && contextual.includes("Unblock")
	const cannotAdd =
		Array.isArray(buttons) && buttons.some((button) => field(button, "type") === "CannotAddFriend")

	if (canUnblock) {
		document.body.dataset["btrBlocked"] = "them"
	} else if (json && !about && cannotAdd) {
		document.body.dataset["btrBlocked"] = "you"
	}
}

const showDescription = ({ ctx, root }: Layout, json: ProfileJson | null) => {
	const about = componentOf(json, "About")
	const descText = field(about, "description")
	const desc = req(root, ".btr-profile-description-content")

	if (!descText) {
		desc.replaceChildren(
			html`<div class="section-content-off btr-section-content-off">
				${about ? "No bio yet" : json ? "Hidden from you" : "Could not load the bio"}
			</div>`,
		)
		return
	}

	desc.textContent = String(descText)

	// Linked as Roblox's own layout does, so its Roblox links can show what they point to.
	if (ctx.settings.isOn("general.richLinks")) {
		desc.dataset["btrLinkify"] = "profile"
		injectScript.call("linkify", `[data-btr-linkify="profile"]`)
	}

	addShowMore(desc)
}

const showSocialLinks = ({ root }: Layout, about: unknown) => {
	const socialLinks = field(about, "socialLinks")

	if (!socialLinks) {
		return
	}

	for (const [key, entry] of Object.entries(socialLinks)) {
		if (!entry) {
			continue
		}

		const link = html<HTMLAnchorElement>`<a class="btr-social-link" href=${field(entry, "url")}
			><span class="icon icon-regular-${key === "x" ? "twitter" : key}"></span
		></a>`
		req(root, ".btr-profile-social-links").append(link)
	}
}

const showNameHistory = ({ root }: Layout, about: unknown) => {
	const names = field(about, "nameHistory")
	const nameHistory = Array.isArray(names) ? names.filter((name: unknown) => typeof name === "string") : []

	if (nameHistory.length) {
		const history = req(root, ".btr-name-history")
		req(history, ".btr-name-history-tip").textContent = nameHistory.join("\n")
		history.setAttribute("aria-label", `Previous usernames: ${nameHistory.join(", ")}`)
		history.style.display = ""
	}
}

/** The bio, links, name history and stats; the place visits add up their public games. */
export const fillAbout = (layout: Layout, games: Promise<unknown>): void => {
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
		showNameHistory(layout, about)

		const joinDate = field(about, "joinDateTime")
		if (typeof joinDate === "string" && joinDate) {
			req(root, ".btr-stats-joindate").textContent = dateFormat(new Date(joinDate), "M/D/YYYY")
		}

		void games.then((json) => {
			const list = field(json, "data")

			if (Array.isArray(list)) {
				req(root, ".btr-stats-placevisits").textContent = formatNumber(sumVisits(list))
			}
		})

		const friendsPlaceholder = find<HTMLElement>(root, ".placeholder-friends")
		if (friendsPlaceholder) {
			friendsPlaceholder.style.display = "none"
		}
	})
}
