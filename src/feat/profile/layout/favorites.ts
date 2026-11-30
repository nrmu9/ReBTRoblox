import { html } from "@/core/html"
import { ready } from "@/core/util"
import type { Layout } from "@/feat/profile/layout/types"
import { createPager } from "@/ui/legacyPager"
import { AssetType } from "@/rbx/Constants"
import { RobloxApi } from "@/rbx/RobloxApi"
import { thumbnails, type ThumbRequest } from "@/api/cache"
import { on } from "@/core/events"
import { req, find, findAll } from "@/core/query"

const PAGE_SIZE = 6
const FETCH_SIZE = 100

const CREATOR_STORE_TYPES: number[] = [
	AssetType.Audio,
	AssetType.Model,
	AssetType.Decal,
	AssetType.Animation,
	AssetType.Plugin,
	AssetType.MeshPart,
	AssetType.Video,
]

const categoryMenu = () =>
	html` <div class="input-group-btn">
		<button type="button" class="input-dropdown-btn" data-toggle="dropdown" aria-expanded="false">
			<span class="rbx-selection-label" data-bind="label">Places</span>
			<span class="icon-down-16x16"></span>
		</button>
		<ul data-toggle="dropdown-menu" class="dropdown-menu" role="menu">
			<li data-value="8"><a href="#">Accessories</a></li>
			<li data-value="24"><a href="#">Animations</a></li>
			<li data-value="3"><a href="#">Audio</a></li>
			<li data-value="13"><a href="#">Decals</a></li>
			<li data-value="18"><a href="#">Faces</a></li>
			<li data-value="19"><a href="#">Gear</a></li>
			<li data-value="17"><a href="#">Heads</a></li>
			<li data-value="40"><a href="#">Meshes</a></li>
			<li data-value="10"><a href="#">Models</a></li>
			<li data-value="12"><a href="#">Pants</a></li>
			<li data-value="9"><a href="#">Places</a></li>
			<li data-value="38"><a href="#">Plugins</a></li>
			<li data-value="11"><a href="#">Shirts</a></li>
			<li data-value="2"><a href="#">T-Shirts</a></li>
		</ul>
	</div>`

/** One page of their favorites in a category, as cards' data; places, creator store assets and catalog items each have their own API. */
const fetchFavorites = (userId: number, category: number, cursor: string): Promise<any> => {
	if (category === AssetType.Place) {
		return RobloxApi.games.getFavorites(userId, FETCH_SIZE, cursor).then((json) => {
			json.data = json.data.map((x: any) => ({
				url: `/games/${x.rootPlace?.id}/`,
				id: x.rootPlace?.id,
				gameId: x.id,
				assetTypeId: category,
				name: x.name,
				creator: {
					id: x.creator.id,
					type: x.creator.type,
					name: x.creator.name,
					verified: false,
				},
			}))

			return json
		})
	}

	if (CREATOR_STORE_TYPES.includes(category)) {
		return RobloxApi.toolboxService.getFavorites(userId, category, FETCH_SIZE, cursor).then((json) => {
			json.data = json.data.map((x: any) => ({
				url: `https://create.roblox.com/store/asset/${x.asset.id}/`,
				id: x.asset.id,
				assetTypeId: x.asset.assetTypeId,
				name: x.asset.name,
				creator: {
					id: x.creator.creator.match(/\/(\d+)/)?.[1],
					type: x.creator.creator.includes("user/") ? "User" : "Group",
					name: x.creator.name,
					verified: x.creator.verified,
				},
			}))

			return json
		})
	}

	return RobloxApi.catalog.getFavorites(userId, category, FETCH_SIZE, cursor).then((json) => {
		json.data = json.data.map((x: any) => ({
			url: `/catalog/${x.id}/`,
			id: x.id,
			assetTypeId: x.assetType,
			name: x.name,
			creator: {
				id: x.creatorTargetId,
				type: x.creatorType,
				name: x.creatorName,
				verified: x.creatorHasVerifiedBadge,
			},
		}))

		return json
	})
}

const favoriteCard = (item: any) =>
	html` <li class="list-item game-card">
		<div class="card-item game-card-container">
			<a href="${item.url}" title="${item.name}">
				<div class="game-card-thumb-container">
					<img class="game-card-thumb card-thumb" src="" />
				</div>
				<div class="text-overflow game-card-name" title="${item.name}" ng-non-bindable>
					${item.name}
				</div>
			</a>
			<div class="game-card-name-secondary btr-creator-link-container">
				<span class="text-secondary">By </span>
				<a
					class="text-link text-overflow btr-creator-link"
					title="${item.creator.name}"
					href="${item.creator.type === "User" ? `/users/${item.creator.id}/profile` : `/communities/${item.creator.id}/community`}"
				>
					${item.creator.name}
				</a>
			</div>
		</div>
	</li>`

/** Their favorites, Places first, with a menu for the other categories. */
export const initFavorites = ({ root, userId }: Layout): void => {
	const favorites = req(root, ".btr-profile-favorites")
	const hlist = req(favorites, ".hlist")
	hlist.setAttribute("ng-non-bindable", "")

	const pager = createPager(false, true)
	hlist.after(pager)

	let isLoading = false
	let lastCategory: any = null

	const dropdown = categoryMenu()
	req(favorites, ".container-header").append(dropdown)

	const favoriteData: Record<string, any> = {}

	const loadPage = async (category: number, page: number) => {
		if (isLoading) {
			return
		}

		const changedCategory = lastCategory !== category

		lastCategory = category

		let data = favoriteData[category]

		if (!data) {
			data = {
				items: [],
				nextPage: 1,
				nextPageCursor: "",
				hasMore: true,
			}

			favoriteData[category] = data
		}

		const pageStart = (page - 1) * PAGE_SIZE
		const pageEnd = pageStart + PAGE_SIZE

		while (data.hasMore && pageEnd > data.items.length) {
			isLoading = true
			const json = await fetchFavorites(userId, category, data.nextPageCursor)
			isLoading = false

			if (!json?.data) {
				return
			}

			data.items.push(...json.data)

			data.nextPage += 1
			data.nextPageCursor = json.nextPageCursor

			data.hasMore = !!data.nextPageCursor
			data.totalItems = data.hasMore ? data.items.length + 1 : data.items.length
		}

		pager.setPage(page)
		pager.setMaxPage(Math.floor((data.totalItems - 1) / PAGE_SIZE) + 1)
		hlist.replaceChildren()

		if (changedCategory) {
			hlist.style.minHeight = ""
		}

		if (pageStart >= data.items.length) {
			const categoryName = find(dropdown, `li[data-value="${category}"]`)?.textContent
			hlist.append(
				html`<div class="section-content-off btr-section-content-off">
					This user has no favorite ${categoryName}
				</div>`,
			)
			return
		}

		const requests: ThumbRequest[] = []
		const cards: any[] = []

		for (let i = pageStart; i < pageEnd; i++) {
			const item = data.items[i]
			if (!item) {
				break
			}

			const card = favoriteCard(item)

			requests.push({
				format: "Webp",
				size: "150x150",
				id: category === AssetType.Place ? item.gameId : item.id,
				type: category === AssetType.Place ? "GameIcon" : "Asset",
			})
			cards.push(card)

			hlist.append(card)
		}

		if (changedCategory) {
			hlist.style.minHeight = `${hlist.scrollHeight + 1}px`
		}

		if (requests.length) {
			requests.forEach((request, index) => {
				void thumbnails.lookup(request).then((thumb) => {
					if (thumb) {
						req<HTMLImageElement>(cards[index], ".game-card-thumb").src = thumb.imageUrl ?? ""
					}
				})
			})
		}
	}

	const onclick = (ev: Event) => {
		ev.preventDefault()
		const cat = +(ev.currentTarget as HTMLElement).getAttribute("data-value")!
		if (Number.isSafeInteger(cat)) {
			void loadPage(cat, 1)
		}
	}

	for (const btn of findAll(dropdown, ".dropdown-menu li")) {
		on(btn, "click", onclick)
	}

	pager.onsetpage = (page) => loadPage(lastCategory, page)
	ready(() => loadPage(AssetType.Place, 1))
}
