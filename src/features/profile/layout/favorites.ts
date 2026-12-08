import { html } from "@/dom/html"
import { ready } from "@/util"
import type { Layout } from "@/features/profile/layout/types"
import { createPager } from "@/ui/pager"
import { EMPTY_NOTE } from "@/features/profile/layout/template"
import { AssetType } from "@/engine/Constants"
import { api } from "@/api"
import { thumbnails, type ThumbRequest } from "@/api/cache"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { field, type Page } from "@/api/check"
import { CreatorType } from "@/api/enums"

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

const CATEGORIES: ReadonlyArray<readonly [number, string]> = [
	[AssetType.Hat, "Accessories"],
	[AssetType.Animation, "Animations"],
	[AssetType.Audio, "Audio"],
	[AssetType.Decal, "Decals"],
	[AssetType.Face, "Faces"],
	[AssetType.Gear, "Gear"],
	[AssetType.Head, "Heads"],
	[AssetType.MeshPart, "Meshes"],
	[AssetType.Model, "Models"],
	[AssetType.Pants, "Pants"],
	[AssetType.Place, "Places"],
	[AssetType.Plugin, "Plugins"],
	[AssetType.Shirt, "Shirts"],
	[AssetType.TShirt, "T-Shirts"],
]

interface Favorite {
	url: string
	id: number
	gameId?: number
	assetTypeId: unknown
	name: unknown
	creator: { id: unknown; type: unknown; name: unknown; verified: unknown }
}

interface FavoritePage {
	data: Favorite[]
	nextPageCursor: string
}

const readFavorites = (page: Page<unknown>, read: (item: unknown) => Favorite): FavoritePage => ({
	data: page.items.map(read),
	nextPageCursor: page.next,
})

/** One page of their favorites in a category as card data. Places, creator store assets and catalog items each have their own API. */
const fetchFavorites = (userId: number, category: number, cursor: string): Promise<FavoritePage> => {
	if (category === AssetType.Place) {
		return api.games.favorites({ userId, limit: FETCH_SIZE, cursor }).then((json) =>
			readFavorites(json, (x) => {
				const placeId = field(x, "rootPlace", "id")

				return {
					url: `/games/${placeId}/`,
					id: Number(placeId),
					gameId: Number(field(x, "id")),
					assetTypeId: category,
					name: field(x, "name"),
					creator: {
						id: field(x, "creator", "id"),
						type: field(x, "creator", "type"),
						name: field(x, "creator", "name"),
						verified: false,
					},
				}
			}),
		)
	}

	if (CREATOR_STORE_TYPES.includes(category)) {
		return api.catalog
			.storeFavorites({ userId, assetType: category, limit: FETCH_SIZE, cursor })
			.then((json) =>
				readFavorites(json, (x) => {
					const assetId = field(x, "asset", "id")
					const creator = String(field(x, "creator", "creator"))

					return {
						url: `https://create.roblox.com/store/asset/${assetId}/`,
						id: Number(assetId),
						assetTypeId: field(x, "asset", "assetTypeId"),
						name: field(x, "asset", "name"),
						creator: {
							id: creator.match(/\/(\d+)/)?.[1],
							type: creator.includes("user/") ? CreatorType.User : CreatorType.Group,
							name: field(x, "creator", "name"),
							verified: field(x, "creator", "verified"),
						},
					}
				}),
			)
	}

	return api.catalog.favorites({ userId, assetType: category, limit: FETCH_SIZE, cursor }).then((json) =>
		readFavorites(json, (x) => ({
			url: `/catalog/${field(x, "id")}/`,
			id: Number(field(x, "id")),
			assetTypeId: field(x, "assetType"),
			name: field(x, "name"),
			creator: {
				id: field(x, "creatorTargetId"),
				type: field(x, "creatorType"),
				name: field(x, "creatorName"),
				verified: field(x, "creatorHasVerifiedBadge"),
			},
		})),
	)
}

const favoriteCard = (item: Favorite) =>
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
					href="${item.creator.type === CreatorType.User ? `/users/${item.creator.id}/profile` : `/communities/${item.creator.id}/community`}"
				>
					${item.creator.name}
				</a>
			</div>
		</div>
	</li>`

interface CategoryData {
	items: Favorite[]
	nextPage: number
	nextPageCursor: string
	hasMore: boolean
	totalItems: number
}

/** Their favorites, Places first, with a menu for the other categories. */
export const initFavorites = ({ root, userId }: Layout): void => {
	const favorites = req(root, ".btr-profile-favorites")
	const hlist = req(favorites, ".hlist")
	hlist.setAttribute("ng-non-bindable", "")

	const pager = createPager({ onPage: (page) => void loadPage(lastCategory ?? AssetType.Place, page) })
	hlist.after(pager.element)

	let isLoading = false
	let lastCategory: number | null = null

	void import("@/ui/dropdown").then(({ dropdown }) => {
		const picker = dropdown({
			label: "Favorites category",
			size: "small",
			className: "btr-favorites-category",
			choices: CATEGORIES.map(([value, label]) => ({ value: String(value), label })),
			value: String(lastCategory ?? AssetType.Place),
		})

		on(picker.select, "change", () => {
			// A page still loading ignores the switch, so the dropdown goes back to match.
			if (isLoading) {
				picker.select.value = String(lastCategory ?? AssetType.Place)
				picker.sync()
				return
			}

			void loadPage(Number(picker.select.value), 1)
		})
		req(favorites, ".btr-section-header").append(picker.element)
	})

	const favoriteData: Record<number, CategoryData> = {}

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
				totalItems: 0,
			}

			favoriteData[category] = data
		}

		const pageStart = (page - 1) * PAGE_SIZE
		const pageEnd = pageStart + PAGE_SIZE

		while (data.hasMore && pageEnd > data.items.length) {
			isLoading = true
			const json = await fetchFavorites(userId, category, data.nextPageCursor).catch(() => null)
			isLoading = false

			if (!json?.data) {
				if (!data.items.length) {
					hlist.replaceChildren(
						html`<div class="${EMPTY_NOTE}">Couldn't load these favorites</div>`,
					)
				}

				return
			}

			data.items.push(...json.data)

			data.nextPage += 1
			data.nextPageCursor = json.nextPageCursor

			data.hasMore = !!data.nextPageCursor
			data.totalItems = data.hasMore ? data.items.length + 1 : data.items.length
		}

		pager.setPage(page)
		pager.setPages(Math.floor((data.totalItems - 1) / PAGE_SIZE) + 1)
		hlist.replaceChildren()

		if (changedCategory) {
			hlist.style.minHeight = ""
		}

		if (pageStart >= data.items.length) {
			const categoryName = CATEGORIES.find(([value]) => value === category)?.[1]
			hlist.append(html`<div class="${EMPTY_NOTE}">This user has no favorite ${categoryName}</div>`)
			return
		}

		const requests: ThumbRequest[] = []
		const cards: HTMLElement[] = []

		for (let i = pageStart; i < pageEnd; i++) {
			const item = data.items[i]
			if (!item) {
				break
			}

			const card = favoriteCard(item)

			requests.push({
				format: "Webp",
				size: "150x150",
				id: category === AssetType.Place ? (item.gameId ?? 0) : item.id,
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
						const card = cards[index]

						if (card) {
							req(card, "img.game-card-thumb").src = thumb.imageUrl ?? ""
						}
					}
				})
			})
		}
	}

	ready(() => loadPage(AssetType.Place, 1))
}
