import { emit } from "@/core/btrEvents"
import { storage } from "@/core/extensionStorage"
import { defineFeature } from "@/core/features/define"
import { trapScroll } from "@/core/dom"
import { html } from "@/core/html"
import { injectScript } from "@/core/messaging"
import { SETTINGS } from "@/feat/settings"
import { toastArea } from "@/feat/toasts"
import { leave } from "@/core/leave"
import { showMajorRelease, type Release } from "@/feat/whatsNewMajor"

// Newest first; a release with nothing worth telling has no notes and shows no card.

const NOTES: Release[] = [
	{
		version: "5.0.0",
		headline: "The biggest update yet. Here's what's new.",
		notes: [
			{
				section: "Profiles and friends",
				title: "Instant Join",
				text: "Wait for someone to join a game, and follow them in as soon as a spot opens. It's the play button on their profile.",
				page: "profile",
			},
			{
				section: "Profiles and friends",
				title: "More about people",
				text: "Profiles show if someone follows you, mutual friends with a Mutuals tab, how you became friends, and whether they're age checked or ID verified.",
				page: "profile",
			},
			{
				section: "Profiles and friends",
				title: "Hidden experiences",
				text: "See the games someone or a community made that aren't public, when their inventory is visible.",
			},
			{
				section: "Profiles and friends",
				title: "Friend requests",
				text: "Every request shows when it was sent and where from. Filter and sort them by mutual friends, account age, origin or verified badge.",
				page: "profile",
			},
			{
				section: "Profiles and friends",
				title: "Pinned friends and notes",
				text: "Pin friends so they always come first, and keep private notes on any profile. Both are in the ... menu on a profile, and notes stay on your device.",
				page: "profile",
			},
			{
				section: "Profiles and friends",
				title: "Unfriend alerts",
				text: "Find out when someone unfriends you, and who it was.",
				page: "activity",
			},
			{
				section: "Profiles and friends",
				title: "What they're playing",
				text: "See the exact place someone is in, like a game's trading hub, and the game you play together most.",
				page: "profile",
			},
			{
				section: "Profiles and friends",
				title: "Avatars and outfits",
				text: "Currently Wearing is grouped by kind. Download anyone's avatar as a picture and look through their saved outfits from the ... menu.",
				page: "profile",
			},
			{
				section: "Profiles and friends",
				title: "Communities",
				text: "Profiles show each community role and can sort and filter them. Community pages show when they were made and their total visits, and your list has a Pending tab.",
				page: "groups",
			},
			{
				section: "Profiles and friends",
				title: "Banned profiles",
				text: "See what's still public about a banned account instead of an error page.",
				page: "profile",
			},
			{
				section: "Profiles and friends",
				title: "Clean up in bulk",
				text: "Unfriend, leave communities or unblock people several at a time. Nothing happens until you confirm the list.",
				page: "profile",
			},
			{
				section: "Games and servers",
				title: "Play in a region",
				text: "Pick a region next to Play, and ReBTRoblox finds a server there with room.",
				page: "gamedetails",
			},
			{
				section: "Games and servers",
				title: "Better server list",
				text: "Every server shows its region, uptime, version and performance. Filter by uptime or version, pin your private servers, and see what you're joining before the game opens.",
				page: "gamedetails",
			},
			{
				section: "Games and servers",
				title: "Quick Play and bookmarks",
				text: "Hover any game to play it right away or join one of your private servers. Bookmark games and find them in their own row on Home.",
				page: "general",
			},
			{
				section: "Games and servers",
				title: "Game pages",
				text: "Developer products in the Store tab, a Subplaces tab, the place version, badge sorting, and pages for private and moderated games.",
				page: "gamedetails",
			},
			{
				section: "Games and servers",
				title: "Store sales and events",
				text: "Sale prices in the Store tab with a For sale and Discounted filter, exact created and updated times, and past events with how many went.",
				page: "gamedetails",
			},
			{
				section: "Games and servers",
				title: "Your private servers",
				text: "Copy or make a new link and switch Friends allowed right from the server list, or hide other people's servers.",
				page: "gamedetails",
			},
			{
				section: "Games and servers",
				title: "Quick outfits",
				text: "Wear one of your saved outfits from a game page before you play, with Undo.",
				page: "avatar",
			},
			{
				section: "Search",
				title: "Quick search",
				text: "Friends, games and items show up as you type in the search bar, and your recent searches are one click away.",
				page: "general",
			},
			{
				section: "Robux and purchases",
				title: "No more reloading",
				text: "Buying a pass or an item updates the page in place: your Robux go down and it shows as owned, without the page reloading.",
				page: "itemdetails",
			},
			{
				section: "Robux and purchases",
				title: "Balance after purchase",
				text: "Buy dialogs show how many Robux you'll have left.",
			},
			{
				section: "Robux and purchases",
				title: "Total spent",
				text: "See everything you've spent, in Robux and money, with a breakdown by month, creator and experience on the Transactions page.",
				page: "transactions",
			},
			{
				section: "Robux and purchases",
				title: "Send Robux",
				text: "Roblox Plus members can send Robux right from someone's profile.",
			},
			{
				section: "Robux and purchases",
				title: "Total earned",
				text: "See what you've earned from sales and payouts, with a Revenue breakdown, and when pending Robux become available.",
				page: "transactions",
			},
			{
				section: "Items and avatars",
				title: "Item details",
				text: "Item pages show which bundle an item is part of, its last price when off sale, when you got it and last wore it, and which friends own it.",
				page: "itemdetails",
			},
			{
				section: "Items and avatars",
				title: "Hidden items",
				text: "Moderated and hidden items open on their own page instead of sending you back to the Marketplace.",
				page: "itemdetails",
			},
			{
				section: "Items and avatars",
				title: "Avatar editor search",
				text: "Search everything you own, and filter by type, creator or limiteds.",
				page: "avatar",
			},
			{
				section: "Items and avatars",
				title: "Better previews",
				text: "Previews show glowing textures and dense fire properly, and retry by themselves when Roblox is slow instead of staying blank.",
				page: "itemdetails",
			},
			{
				section: "Activity",
				title: "Checking speed",
				text: "Choose how often people, games and communities are checked, for everyone or each one on its own, with a clear warning when it's a lot.",
				page: "activity",
			},
			{
				section: "Activity",
				title: "A bigger panel",
				text: "The Activity panel is bigger, groups bursts like 150 new followers into one line, and every log can be searched.",
				page: "activity",
			},
			{
				section: "Privacy",
				title: "Privacy menu",
				text: "A shield in the top bar changes who can see you online, join you, invite you and see your inventory, in one click.",
				page: "general",
			},
			{
				section: "Privacy",
				title: "Kept to yourself",
				text: "The people you watch, your pinned friends and your notes are kept away from Roblox's pages.",
			},
		],
	},
	{
		version: "4.7.4",
		notes: [
			{
				title: "New avatar editor",
				text: "Roblox is moving some accounts to a new avatar editor. Adjust, Advanced, full range body colors and Skip R6 Warning all work there now.",
			},
			{
				title: "Smoother in Firefox",
				text: "Opening and closing the settings and Activity no longer stutters.",
			},
			{
				title: "Activity",
				text: "Closing someone you opened from the panel takes you back to the panel.",
			},
			{
				title: "Communities",
				text: "Events stay in their usual place, and there's a new More button next to the member count. Exact member counts show right away, without the rounded number flashing first.",
				page: "groups",
			},
			{
				title: "Fixes",
				text: "Private inventories show a short note on profiles. Game page dates work in every language. Moved and resized accessories sit right in previews.",
			},
		],
	},
	{
		version: "4.7.3",
		notes: [
			{
				title: "Activity links",
				text: "Names in Activity now link to their profile, game or community.",
			},
			{
				title: "Fixes",
				text: "Newer accessories and layered clothing show up in item previews again. The explorer links their meshes and textures too. Big numbers fit in the Activity filters now.",
			},
		],
	},
	{
		version: "4.7.0",
		notes: [
			{
				title: "Reorder Home",
				text: "Put Home's rows in whatever order you want.",
				page: "home",
			},
			{
				title: "Adjust accessories",
				text: "Accessory adjusting is back. Click Adjust under your avatar in the editor.",
			},
			{
				title: "Robux to cash",
				text: "Updated for Roblox's new Robux prices, and you can set your own rate now.",
				page: "general",
			},
			{
				title: "Full friends lists",
				text: "Friend counts turn red at 1,000, Roblox's limit.",
			},
			{
				title: "Fixes",
				text: "The messages page, Keep Sidebar Open and inventory removing all work properly again, plus a few smaller fixes.",
			},
		],
	},
	{
		version: "4.6.4",
		notes: [
			{
				title: "Old profile header",
				text: "Want the old header back too? Turn on Classic Header in the Profile settings.",
				page: "profile",
			},
			{
				title: "Previous usernames",
				text: "Old usernames are back on profiles. Hover the clock under someone's description to see them.",
			},
			{
				title: "Chat",
				text: "Having a bunch of Roblox tabs open shouldn't break chat anymore.",
			},
			{
				title: "Fixes",
				text: "Friend request and message counts show up in the top bar again.",
			},
		],
	},
	{
		version: "4.6.0",
		notes: [
			{
				title: "Old profile layout",
				text: "The avatar is back inside About like on the old profile, instead of the big banner across the top. It's on by default. If you like the banner better, turn off Classic Layout in the Profile settings.",
				page: "profile",
			},
			{
				title: "Fixes",
				text: "Games someone added to their profile, like ones from a community, were missing. They show first now, followed by the rest of that person's public games. Some games came up as a blank row, which is fixed too. If Roblox can't load someone's 3D avatar, you get their normal picture instead of an empty box. Roblox Plus no longer shows up twice in the navigation settings on accounts without Plus. The WebSocket errors in Chrome's console are gone, and so is the Brave warning.",
			},
		],
	},
	{
		version: "4.5.0",
		notes: [
			{
				title: "Activity panel",
				text: "There's a new panel with everything ReBTRoblox has recorded in one place: what changed lately, the people you watch, the games and communities you track, and a You tab with your own friends, followers, requests and playtime. Anything in it can be checked right away with Check now. Open it from the menu at the top right, or add a sidebar link under Navigation, and start watching someone from the ... menu on their profile.",
			},
			{
				title: "Charts",
				text: "Activity charts can be zoomed by dragging across them, switched to a per-day view, and saved as a CSV. They also mark game updates and community shouts. Tracked games now keep favorites and likes too, and a person's stats show how long they're online each day and when they're usually on.",
			},
			{
				title: "Live game pages",
				text: "The player count, visits and likes on a game page update while you're looking at it. The page also shows how long you've played the game and which servers you were in recently.",
			},
			{
				title: "Chat search",
				text: "Chats have a search button. It goes through the whole conversation, and clicking a result scrolls back to that message.",
			},
			{
				title: "Your own layout",
				text: "Drag top bar and sidebar items to reorder them, and hide the ones you don't use, Roblox's featured game included. Home can hide its banner and the friends row. It's all under Navigation and Home in the settings.",
			},
			{
				title: "Unfriend and unfollow from your lists",
				text: "Every entry in your friends, following and communities lists has a ... button to unfriend, unfollow or leave without opening the page. It asks before doing anything.",
			},
			{
				title: "Avatar previews",
				text: "Item previews show particles, fire, sparkles and lights, and they load faster.",
			},
			{
				title: "Settings sync",
				text: "Your settings sync through your Firefox or Chrome account, so they carry over to your other computers and come back after a reinstall. There's also a backup that saves your settings and recorded activity to a file.",
				page: "backup",
			},
			{
				title: "Fixes",
				text: "Chats that only showed the latest message, or got stuck sending, load properly. The friend log says who ended a friend request or friendship. Server sorts like Best latency work with the paged server list, weekday names are fixed, and profiles of people who blocked you load and tell you so. When Roblox rate limits ReBTRoblox, it waits the limit out instead of retrying right away. Item previews and community pages work properly on Chrome.",
			},
		],
	},
]

const parts = (version: string) => version.split(".").map((part) => Number.parseInt(part, 10) || 0)

/** Negative if a is older than b, positive if newer. */
const compare = (a: string, b: string) => {
	const [x, y] = [parts(a), parts(b)]

	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const diff = (x[i] ?? 0) - (y[i] ?? 0)
		if (diff) {
			return diff
		}
	}

	return 0
}

const notesBetween = (from: string, to: string) =>
	NOTES.filter((release) => compare(release.version, from) > 0 && compare(release.version, to) <= 0)

/** Several updates before a page is seen keep the oldest version, so the card covers all. */
export const recordUpdate = (details: chrome.runtime.InstalledDetails): void => {
	const to = chrome.runtime.getManifest().version

	if (
		details.reason !== "update" ||
		!details.previousVersion ||
		compare(to, details.previousVersion) <= 0
	) {
		return
	}

	void storage.get("whatsNew").then(({ whatsNew: pending }) => {
		const from =
			pending && compare(pending.from, details.previousVersion!) < 0
				? pending.from
				: details.previousVersion!

		return storage.set("whatsNew", { from, to })
	})
}

let card: HTMLElement | null = null

const showReleases = (releases: Release[], onDismiss?: () => void): void => {
	card?.remove()
	card = null

	if (!releases.length) {
		return
	}

	const major = releases.find((release) => release.headline)

	if (major) {
		showMajorRelease(
			major,
			releases.filter((release) => release !== major),
			onDismiss,
		)
		return
	}

	const newest = releases[0].version
	card = html`<div class="btr-whatsnew" role="dialog" aria-labelledby="btr-whatsnew-title">
		<div class="btr-whatsnew-head">
			<span class="btr-whatsnew-heading">
				<span class="btr-whatsnew-badge">New</span>
				<strong id="btr-whatsnew-title">ReBTRoblox ${newest}</strong>
			</span>
			<button type="button" class="btr-whatsnew-close" aria-label="Close">
				<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
					<path
						d="M6 6l12 12M18 6L6 18"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
					/>
				</svg>
			</button>
		</div>
		<div class="btr-whatsnew-body"></div>
		<div class="btr-whatsnew-actions">
			<button type="button" class="btr-whatsnew-done">Got it</button>
		</div>
	</div>`

	trapScroll(card)
	const body = card.$req(".btr-whatsnew-body")

	for (const release of releases) {
		if (releases.length > 1) {
			body.append(html`<div class="btr-whatsnew-version">${release.version}</div>`)
		}

		const list = html`<ul class="btr-whatsnew-list"></ul>`

		for (const note of release.notes) {
			const item = html`<li>
				<strong>${note.title}</strong>
				<span>${note.text}</span>
			</li>`

			const page = note.page

			if (page) {
				const open = html`<button type="button" class="btr-whatsnew-open">Open in settings</button>`
				open.$on("click", () => {
					emit("btr-open-settings", page)
				})
				item.append(open)
			}

			list.append(item)
		}

		body.append(list)
	}

	const close = () => {
		leave(card)
		card = null
		onDismiss?.()
	}

	card.$req(".btr-whatsnew-close").$on("click", close)
	card.$req(".btr-whatsnew-done").$on("click", close)

	toastArea().prepend(card)
}

export const showCurrentNotes = (): void => {
	const version = chrome.runtime.getManifest().version
	// A build made before its version is bumped has no notes yet, so it shows the newest.
	const current = NOTES.find((release) => compare(release.version, version) <= 0) ?? NOTES[0]

	if (current) {
		showReleases([current])
	}
}

/** The card or dialog about what changed since the last version seen. */
export const whatsNewFeature = defineFeature({
	id: "whatsNew",
	pages: "www",
	run({ watch, signal, onSettingChange }) {
		const read = () =>
			void storage.get("whatsNew").then(({ whatsNew: pending }) => {
				if (!pending || !SETTINGS.get("general.whatsNew")) {
					leave(card)
					card = null
					return
				}

				showReleases(notesBetween(pending.from, pending.to), () => void storage.remove("whatsNew"))
			})

		// Dismissed on one tab, gone from the others.
		storage.onChanged("whatsNew", read, { signal })

		onSettingChange("general.whatsNew", read)
		watch("body", read, { once: true })

		// Dev builds: btrWhatsNew() or btrWhatsNew("4.3.0") in the page console. Nothing is stored.
		if (__DEV__) {
			injectScript.listen("devWhatsNew", (from: unknown) => {
				showReleases(
					typeof from === "string" ? notesBetween(from, NOTES[0].version) : NOTES.slice(0, 1),
				)
			})
		}
	},
})
