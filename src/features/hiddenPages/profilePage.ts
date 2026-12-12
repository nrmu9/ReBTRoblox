import type { FollowList } from "@/api/endpoints/friends"
import { api, orNull } from "@/api"
import { thumbnails } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { waitFor } from "@/dom/watch"
import { formatNumber, formatUrlName } from "@/util"
import { SETTINGS } from "@/platform/settings"
import { getIcons } from "@/features/privateGames/data"
import { hideErrorPage, showErrorPage, showLoading } from "@/features/hiddenPages/errorPage"
import {
	type BannedUser,
	type ProfileCard,
	parseBadges,
	parseBannedUser,
	parseGames,
	parseGroups,
} from "@/features/hiddenPages/parse"
import { showJoinDate } from "@/features/profile/joinDate"
import { req } from "@/dom/query"
import { keptOf, savedOn } from "@/features/activity/keptView"
import { EMPTY_NOTE } from "@/features/profile/layout/template"
import { memberships } from "@/features/groups/memberships"
import {
	SECTION_HEADER,
	SECTION_TITLE,
	STAT_LABEL,
	STAT_VALUE,
	TILE_META,
	TILE_THUMB,
	TILE_TITLE,
} from "@/features/profile/layout/template"
import { AccessFilter } from "@/api/enums"
import { toUserId, type UserId } from "@/api/ids"

// Shows what Roblox still returns about a banned account. Uses the profile layout from css/profile.css.

const CARDS_SHOWN = 8

const count = (userId: UserId, list: "friends" | FollowList): Promise<number | null> =>
	orNull(api.friends.count({ userId, list }))

const pill = (value: number | null, label: string) =>
	html`<span
		class="relative flex justify-center items-center radius-circle padding-left-medium padding-right-medium height-800 text-label-medium bg-shift-300 content-action-utility"
		><span class="padding-y-xsmall text-no-wrap text-truncate-end"
			>${value === null ? label : `${formatNumber(value)} ${label}`}</span
		></span
	>`

const header = (user: BannedUser, headshot: string | undefined) => {
	const element = html`<div class="user-profile-header btr-banned-header flex flex-col gap-large">
		<div class="flex gap-medium items-center min-width-0">
			<span class="btr-banned-headshot radius-circle bg-shift-300"></span>
			<div class="flex flex-col min-width-0">
				<span class="items-center gap-small flex min-width-0">
					<span class="text-heading-large min-width-0 text-truncate-end text-no-wrap"
						>${user.displayName}</span
					>
					<span class="btr-banned-chip flex items-center radius-circle text-label-small"
						>Banned</span
					>
				</span>
				<span class="text-body-medium content-muted text-truncate-end text-no-wrap"
					>@${user.name}</span
				>
			</div>
		</div>
		<div class="btr-banned-pills flex-nowrap gap-small flex"></div>
	</div>`

	if (headshot) {
		req(element, ".btr-banned-headshot").append(html`<img src="${headshot}" alt="${user.displayName}" />`)
	} else {
		req(element, ".btr-banned-headshot").append(
			html`<span class="btr-banned-no-headshot content-muted">
				<span class="icon icon-regular-circle-slash size-800"></span>
				<span class="text-body-small">Image removed</span>
			</span>`,
		)
	}

	return element
}

const section = (className: string, title: string) =>
	html`<div class="${className}">
		<div class="${SECTION_HEADER}"><h2 class="${SECTION_TITLE}">${title}</h2></div>
		<div><div class="btr-card-list"></div></div>
	</div>`

const card = (entry: ProfileCard, icon: string | undefined) => {
	const element = html`<div class="card">
		<a class="card-link" href="${entry.path}/${formatUrlName(entry.name)}" title="${entry.name}">
			<span class="${TILE_THUMB}"></span>
			<span class="${TILE_TITLE}">${entry.name}</span>
		</a>
	</div>`

	if (icon) {
		req(element, ".card-thumb-container").append(html`<img class="card-thumb" src="${icon}" alt="" />`)
	}

	if (entry.lines.length) {
		const meta = html`<div class="btr-card-meta padding-top-xsmall"></div>`
		meta.append(...entry.lines.map((line) => html`<div class="${TILE_META}">${line}</div>`))
		req(element, ".card-link").append(meta)
	}

	return element
}

const fillCards = async (
	element: HTMLElement,
	entries: Promise<ProfileCard[]>,
	icons: (ids: number[]) => Promise<Map<number, string>>,
) => {
	const shown = (await entries).slice(0, CARDS_SHOWN)

	if (!shown.length) {
		element.remove()
		return
	}

	const thumbs = await icons(shown.map((entry) => entry.id))
	req(element, ".btr-card-list").append(...shown.map((entry) => card(entry, thumbs.get(entry.id))))
}

const buildPage = (user: BannedUser, headshot: string | undefined, avatar: string | undefined) => {
	const page = html`<div class="btr-banned-profile">
		<div class="btr-profile-container">
			<div class="btr-profile-left">
				<div class="btr-profile-about">
					<div class="${SECTION_HEADER}"><h2 class="${SECTION_TITLE}">About</h2></div>
					<div class="btr-profile-about-content bg-surface-300 radius-medium">
						<div class="btr-banned-avatar"></div>
						<div class="btr-banned-notice flex items-center gap-small radius-medium">
							<span class="icon icon-regular-triangle-exclamation"></span>
							<span class="text-label-medium"
								>This account is banned. Only what Roblox still shows is here.</span
							>
						</div>
						<div class="btr-profile-description text-body-medium content-default">
							<div class="btr-profile-description-content"></div>
						</div>
						<div class="btr-profile-stats">
							<div class="btr-profile-stat">
								<div class="${STAT_LABEL}">Join Date</div>
								<div class="${STAT_VALUE} btr-banned-joined"></div>
							</div>
							<div class="btr-profile-stat">
								<div class="${STAT_LABEL}">Place Visits</div>
								<div class="${STAT_VALUE} btr-banned-visits">0</div>
							</div>
						</div>
					</div>
				</div>
			</div>
			<div class="btr-profile-right"></div>
		</div>
	</div>`

	page.prepend(header(user, headshot))

	if (avatar) {
		req(page, ".btr-banned-avatar").append(html`<img src="${avatar}" alt="" />`)
	} else {
		req(page, ".btr-banned-avatar").remove()
	}

	const description = req(page, ".btr-profile-description-content")
	const block = req(page, ".btr-profile-description")

	if (user.description) {
		description.textContent = user.description
	} else {
		// Roblox no longer sends bios with users, so only a saved one can show.
		block.style.display = "none"
		void keptOf(toUserId(user.id)).then((kept) => {
			if (!kept?.bio) {
				block.remove()
				return
			}

			description.textContent = kept.bio.text
			description.prepend(html`<div class="${EMPTY_NOTE}">Saved ${savedOn(kept.bio.at)}</div>`)
			block.style.display = ""
		})
	}

	const joined = req(page, ".btr-banned-joined")

	if (user.created) {
		showJoinDate(joined, new Date(user.created))
	} else {
		joined.textContent = "?"
	}

	return page
}

let rendered: UserId | null = null

export const renderBannedProfile = async (userId: UserId) => {
	if (rendered === userId) {
		return
	}
	rendered = userId

	if (!SETTINGS.get("profile.bannedProfiles")) {
		showErrorPage()
		return
	}

	showLoading()

	const user = parseBannedUser(await orNull(api.users.byId({ userId })))

	if (!user) {
		showErrorPage()
		return
	}

	if (!user.isBanned) {
		location.replace(`/users/${userId}/profile`)
		return
	}

	// A banned account's avatar comes back "Blocked" with a placeholder picture. That reads as no picture.
	const [headshots, avatar, friends, followers, following] = await Promise.all([
		getIcons("AvatarHeadShot", [userId]),
		thumbnails.get({ type: "Avatar", id: userId, size: "420x420" }),
		count(userId, "friends"),
		count(userId, "followers"),
		count(userId, "followings"),
	])

	const page = buildPage(user, headshots.get(userId), avatar ?? undefined)

	req(page, ".btr-banned-pills").append(
		pill(friends, "Friends"),
		pill(followers, "Followers"),
		pill(following, "Following"),
	)

	const badges = section("btr-profile-playerbadges", "Badges")
	const groups = section("btr-profile-groups", "Communities")
	const games = section("btr-profile-games btr-banned-games", "Experiences")

	req(page, ".btr-profile-left").append(badges, groups)
	req(page, ".btr-profile-right").append(games)

	const listed = <T>(page: Promise<{ items: T[] }>) => orNull(page).then((found) => found?.items ?? [])

	const gamesAnswer = orNull(
		api.games.ofUser({ userId, accessFilter: AccessFilter.Public, limit: 50, sortOrder: "Asc" }),
	).then((found) => (found ? parseGames(found.items) : null))
	const gameList = gamesAnswer.then((list) => list ?? [])

	// A list that didn't load says nothing about their visits.
	void gamesAnswer.then((list) => {
		const visits = list?.reduce((sum, game) => sum + game.visits, 0)
		req(page, ".btr-banned-visits").textContent = visits === undefined ? "--" : formatNumber(visits)
	})

	void fillCards(
		badges,
		listed(api.badges.ofUser({ userId, limit: 10, sortOrder: "Desc" })).then(parseBadges),
		(ids) => getIcons("BadgeIcon", ids),
	)
	void fillCards(
		groups,
		memberships(userId, { reuse: false }).then((roles) => parseGroups(roles ?? [])),
		(ids) => getIcons("GroupIcon", ids),
	)
	void fillCards(
		games,
		gameList.then((list) => list.map((game) => game.card)),
		(ids) => getIcons("GameIcon", ids),
	)

	document.title = `${user.displayName} (@${user.name}) - Roblox`
	void waitFor("body").then((body) => body?.classList.add("btr-profile", "btr-banned-profile-page"))
	hideErrorPage(page)
}

// Not gated by a setting. With the setting off, the page gets Roblox's own error page back.
export const bannedProfileFeature = defineFeature({
	id: "bannedProfile",
	pages: "bannedprofile",
	live: false,
	async run({ params }) {
		const id = toUserId(Number.parseInt(params[0] ?? "", 10))

		if (Number.isSafeInteger(id) && id > 0) {
			await renderBannedProfile(id)
		}
	},
})
