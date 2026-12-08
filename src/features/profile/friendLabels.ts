import { defineFeature } from "@/runtime/define"
import { profileViewer } from "@/features/profile/viewer"
import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { isId } from "@/platform/pageInput"
import { addProfileMenuItem } from "@/features/profile/profileMenu"
import { onLabelsChange, personLabels } from "@/features/profile/labels"
import { openLabelMenu, openLabelsDialog } from "@/features/profile/labelUi"
import { fillLabelChips } from "@/features/profile/labelChips"
import { toUserId } from "@/api/ids"

const COUNT_LINKS = [
	'.user-profile-header a[href*="#!/friends"]',
	'.user-profile-header a[href*="#!/followers"]',
	'.user-profile-header a[href*="#!/following"]',
	'.user-profile-header a[aria-disabled="true"]',
].join(", ")
// Friends, followers and following.
const COUNT_ROW_LINKS = 3
const HEADER_CHIPS = 3
const CARD_CHIPS = 3

const CARD = "#friends-web-app li.avatar-card"

const headerName = () =>
	document.querySelector("#profile-header-title-container-name")?.textContent?.trim() || "this user"

/** Labels on someone's profile, with a ... menu entry and chips beside their counts. */
export const profileLabelsFeature = defineFeature({
	id: "profileLabels",
	settings: "profile.friendLabels",
	pages: "profile",
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (!viewer || viewer.own) {
			return
		}

		const { userId } = viewer
		const open = () => openLabelsDialog(userId, headerName())

		addProfileMenuItem(
			userId,
			{
				key: "labels",
				label: () => (personLabels(userId).length ? "Edit labels" : "Add label"),
				run: open,
			},
			ctx.signal,
		)

		const holders = new Set<HTMLElement>()
		const show = (holder: HTMLElement) => fillLabelChips(holder, personLabels(userId), HEADER_CHIPS)

		ctx.watch(COUNT_LINKS, (link) => {
			const row = link.parentElement

			if (
				!row ||
				row.querySelectorAll(":scope > a").length < COUNT_ROW_LINKS ||
				row.querySelector(":scope > .btr-profile-labels")
			) {
				return
			}

			const holder = html<HTMLButtonElement>`<button
				type="button"
				class="btr-label-chips btr-profile-labels"
				title="Edit labels"
			></button>`
			on(holder, "click", open)

			holders.add(holder)
			show(holder)
			row.classList.add("btr-labelled-row")
			row.append(holder)
		})

		const stop = onLabelsChange(() => holders.forEach(show))
		ctx.signal.addEventListener("abort", () => {
			stop()
			holders.forEach((holder) => holder.remove())
		})
	},
})

/** Read each time because Roblox reuses cards when paging and gives each the next person's id. */
const cardUser = (card: HTMLElement) => toUserId(Number(card.id) || Number(card.dataset["userId"]))

/** Chips on friend cards, and a tag button to give labels from the card. */
export const friendCardLabelsFeature = defineFeature({
	id: "friendCardLabels",
	settings: "profile.friendLabels",
	pages: "friends",
	run(ctx) {
		const marked = new Map<HTMLElement, () => void>()

		const mark = (card: HTMLElement) => {
			const host = card.querySelector<HTMLElement>(".avatar-card-container")
			const caption = card.querySelector<HTMLElement>(".avatar-card-caption > span")

			if (marked.has(card) || !host || !caption) {
				return
			}

			const chips = html`<div class="btr-label-chips btr-card-labels"></div>`
			const button = html<HTMLButtonElement>`<button
				type="button"
				class="btr-label-toggle radius-circle bg-surface-100 content-default shadow-transient-high"
				aria-label="Labels"
				title="Labels"
				aria-haspopup="menu"
				aria-expanded="false"
			>
				<span class="btr-glyph btr-glyph-tag" aria-hidden="true"></span>
			</button>`

			// The card is a link of its own, which would open the profile.
			on(button, "click", (event: MouseEvent) => {
				event.preventDefault()
				event.stopPropagation()
				const userId = cardUser(card)

				if (isId(userId)) {
					openLabelMenu(
						button,
						userId,
						() => card.querySelector(".avatar-name")?.textContent?.trim() || "this user",
					)
				}
			})
			on(button, "pointerdown", (event: PointerEvent) => event.stopPropagation())

			const update = () => {
				const userId = cardUser(card)
				const labels = isId(userId) ? personLabels(userId) : []
				fillLabelChips(chips, labels, CARD_CHIPS)
				button.hidden = !isId(userId)

				if (!chips.isConnected) {
					caption.append(chips)
				}
			}

			host.classList.add("btr-pin-host")
			host.append(button)
			marked.set(card, update)
			update()
		}

		const refresh = () =>
			marked.forEach((update, card) => {
				if (card.isConnected) {
					update()
				} else {
					marked.delete(card)
				}
			})

		ctx.watch<HTMLElement>(CARD, mark)

		// A reused card holds another person, so its chips follow the new id.
		let queued = false
		const onIds = () => {
			if (!queued) {
				queued = true
				queueMicrotask(() => {
					queued = false
					refresh()
				})
			}
		}

		ctx.watch("#friends-web-app", (root) =>
			ctx.observe(root, { subtree: true, attributeFilter: ["id"] }, onIds),
		)

		const stop = onLabelsChange(refresh)
		ctx.signal.addEventListener("abort", () => {
			stop()
			document
				.querySelectorAll(".btr-card-labels, .btr-label-toggle")
				.forEach((element) => element.remove())
		})
	},
})
