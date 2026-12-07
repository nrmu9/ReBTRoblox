import type { PageName } from "@/runtime/define"

// Types aside, no imports: dev/build.js evaluates this file to lay out the page scripts.

/** Each group's page lists, built as js/pages/<group>.js and added by the manifest to its pages. */
export interface PageGroupModules {
	avatar: typeof import("@/features/pages/avatar")
	catalog: typeof import("@/features/pages/catalog")
	communities: typeof import("@/features/pages/communities")
	create: typeof import("@/features/pages/create")
	game: typeof import("@/features/pages/game")
	home: typeof import("@/features/pages/home")
	inventory: typeof import("@/features/pages/inventory")
	item: typeof import("@/features/pages/item")
	messages: typeof import("@/features/pages/messages")
	people: typeof import("@/features/pages/people")
	spending: typeof import("@/features/pages/spending")
}

export type PageGroup = keyof PageGroupModules

/** The group that holds each page's features, exported under the page's name; a page not here has none. */
export const PAGE_GROUPS = {
	profile: "people",
	friends: "people",
	bannedprofile: "people",
	account: "people",
	gamedetails: "game",
	privategame: "game",
	itemdetails: "item",
	hiddenitem: "item",
	catalog: "catalog",
	inventory: "inventory",
	favorites: "inventory",
	avatar: "avatar",
	home: "home",
	groups: "communities",
	money: "spending",
	groupadmin: "spending",
	messages: "messages",
	create_dashboard: "create",
	create_store: "create",
} as const satisfies { [P in PageName]?: PageGroup }

export type PageWithFeatures = keyof typeof PAGE_GROUPS

type GroupOf<P extends PageWithFeatures> = PageGroupModules[(typeof PAGE_GROUPS)[P]]

/** A page's feature list, as its group exports it. */
export type PageFeatureList<P extends PageWithFeatures> = P extends keyof GroupOf<P> ? GroupOf<P>[P] : never

type Unlisted = { [P in PageWithFeatures]: P extends keyof GroupOf<P> ? never : P }[PageWithFeatures]

/** Fails the typecheck, naming the page, when a group doesn't export a list for one of its pages. */
export const EVERY_PAGE_LISTED: [Unlisted] extends [never] ? true : Unlisted = true

/** Pages whose features also run inside frames: the inventory the profile embeds. Others are top frame only. */
export const FRAME_PAGES = ["inventory"] as const satisfies readonly PageName[]

/** Groups with page world code of their own, src/pageWorld/pages/<group>.ts, built as js/inject-pages/<group>.js. */
export const PAGE_WORLD_GROUPS = [
	"communities",
	"game",
	"inventory",
	"people",
] as const satisfies readonly PageGroup[]
