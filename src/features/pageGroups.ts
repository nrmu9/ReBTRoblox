import type { PageName } from "@/runtime/define"

// Type imports only. dev/build.js evaluates this file to lay out the page scripts.

/** Each group builds to js/pages/<group>.js, which the manifest adds to its pages. */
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

/** The group that exports each page's features under the page's name. Pages not listed have none. */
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

export type PageFeatureList<P extends PageWithFeatures> = P extends keyof GroupOf<P> ? GroupOf<P>[P] : never

type Unlisted = { [P in PageWithFeatures]: P extends keyof GroupOf<P> ? never : P }[PageWithFeatures]

/** Fails the typecheck with the page's name when its group exports no list for it. */
export const EVERY_PAGE_LISTED: [Unlisted] extends [never] ? true : Unlisted = true

/** Pages whose features also run inside frames, like the inventory the profile embeds. Others run in the top frame only. */
export const FRAME_PAGES = ["inventory"] as const satisfies readonly PageName[]

/** Groups with their own page world code in src/pageWorld/pages/<group>.ts. Each builds to js/inject-pages/<group>.js. */
export const PAGE_WORLD_GROUPS = [
	"communities",
	"create",
	"game",
	"home",
	"inventory",
	"people",
] as const satisfies readonly PageGroup[]

/**
 * Groups whose page world code the manifest adds to every page of a host. Creator Hub routes client-side
 * from pages outside the group, and its webpack hook has to be in before the site's first chunk.
 */
export const PAGE_WORLD_HOSTS = {
	create: "create.roblox.com",
} as const satisfies Partial<Record<(typeof PAGE_WORLD_GROUPS)[number], string>>
