import { html } from "@/dom/html"
import { formatUrlName, ready } from "@/util"
import type { Layout } from "@/features/profile/layout/types"
import { createPager } from "@/ui/legacyPager"
import { RobloxApi } from "@/api/RobloxApi"
import { thumbnails } from "@/api/cache"
import { req, find } from "@/dom/query"
import { isId, isRecord, readPage, str } from "@/api/check"
import type { Thumbnail } from "@/api/endpoints/thumbnails"

const PAGE_SIZE = 8
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="

const THUMB_CLASSES: Record<string, string> = {
	Error: "icon-broken",
	InReview: "icon-in-review",
	Blocked: "icon-blocked",
	Pending: "icon-pending",
}

interface PlayerBadge {
	id: number
	name: string
	thumb?: Thumbnail
	thumbUrl?: string
	gettingThumb?: boolean
}

const readBadge = (item: unknown): PlayerBadge | null =>
	isRecord(item) && isId(item["id"]) ? { id: item["id"], name: str(item["name"]) ?? "" } : null

/** Their player badges, newest first, a page at a time. */
export const initPlayerBadges = ({ root, userId }: Layout): void => {
	const section = req(root, ".btr-profile-playerbadges")
	const list = req(section, ".btr-card-list")
	const pager = createPager(true, undefined)

	const playerBadges: PlayerBadge[] = []

	let currentPage = 1
	let isLoading = false
	let hasMorePages = true
	let nextPageCursor = ""

	const openPage = (page: number) => {
		const pageStart = (page - 1) * PAGE_SIZE
		const badges = playerBadges.slice(pageStart, pageStart + PAGE_SIZE)

		currentPage = page
		pager.setPage(currentPage)
		pager.togglePrev(currentPage > 1)
		pager.toggleNext(hasMorePages || pageStart + PAGE_SIZE < playerBadges.length)
		list.replaceChildren()

		if (!badges.length) {
			list.append(
				html`<div class="section-content-off btr-section-content-off">
					This user has no Player Badges
				</div>`,
			)
			section.style.display = "none"
			return
		}

		section.style.display = ""

		for (const data of badges) {
			const badgeUrl = `/badges/${data.id}/${formatUrlName(data.name)}`
			const thumbUrl = data.thumb?.imageUrl || BLANK
			const thumbClass = (data.thumb && THUMB_CLASSES[data.thumb.state]) || ""

			list.append(
				html` <div class="card">
					<a href=${badgeUrl} class="card-link" title=${data.name}>
						<span class="card-thumb-container">
							<img
								class="card-thumb ${thumbClass}"
								src="${thumbUrl}"
								data-badgeId="${data.id}"
							/>
						</span>
						<span class="font-header-2 text-overflow card-name">${data.name}</span>
					</a>
				</div>`,
			)
		}

		if (!list.style.minHeight) {
			list.style.minHeight = `${list.scrollHeight + 1}px`
		}

		if (playerBadges.length > PAGE_SIZE) {
			list.after(pager)
		}

		const needsThumbs = badges.filter((x) => !x.thumbUrl && !x.gettingThumb)
		if (needsThumbs.length) {
			for (const thumb of needsThumbs) {
				thumb.gettingThumb = true
			}

			void thumbnails
				.lookupMany(
					"BadgeIcon",
					needsThumbs.map((x) => x.id),
					"150x150",
				)
				.then((found) => {
					for (const thumb of found) {
						const badge = badges.find((x) => x.id === thumb.targetId)
						if (!badge) {
							continue
						}

						badge.thumb = thumb

						const img = find<HTMLImageElement>(list, `img[data-badgeId="${badge.id}"]`)
						if (img) {
							const thumbClass = THUMB_CLASSES[thumb.state] || ""

							img.src = thumb.imageUrl || BLANK
							if (thumbClass) {
								img.classList.add(thumbClass)
							}
						}
					}
				})
		}
	}

	const loadPage = async (page: number) => {
		if (isLoading) {
			return
		}

		isLoading = true
		page = Math.max(1, page)

		const lastIndex = page * PAGE_SIZE
		while (playerBadges.length < lastIndex && hasMorePages) {
			const json = await RobloxApi.badges.getBadges(userId, "Desc", 100, nextPageCursor)
			const badges = readPage(json, readBadge)

			if (!badges) {
				throw new TypeError("Could not read the badges page")
			}

			nextPageCursor = badges.next
			hasMorePages = !!nextPageCursor

			playerBadges.push(...badges.items)
		}

		page = Math.max(1, Math.min(Math.ceil(playerBadges.length / PAGE_SIZE), page))

		openPage(page)
		isLoading = false
	}

	pager.onprevpage = () => loadPage(currentPage - 1)
	pager.onnextpage = () => loadPage(currentPage + 1)

	ready(() => loadPage(1))
}
