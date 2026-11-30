import type { FeatureContext } from "@/runtime/define"
import { isId } from "@/platform/pageInput"

/** Roblox's game page, as the game page features find it. */
export const GAME = {
	page: "#content > #game-detail-page",
	meta: "#game-detail-meta-data",
	store: "#game-store-container",
	publicServers: "#rbx-public-running-games",
	callsToAction: ".game-calls-to-action",
	contextMenu: "#game-context-menu",
	editPlace: "#game-context-menu .dropdown-menu .VisitButtonEditGLI",
	badges: ".badge-container",
	badgeRow: ">.stack-list>.badge-row",
	statLists: ".game-stat-container,.game-stats-container",
	carousel: "#game-details-carousel-container",
	voting: "#voting-section",
	mainContainer: ".btr-game-main-container",
} as const

/** The place id from the address. */
export const routePlaceId = ({ params }: FeatureContext): number => Number.parseInt(params[0] ?? "", 10)

/** Roblox's meta element, which carries the universe and root place ids. */
export const gameMeta = (ctx: FeatureContext): Promise<HTMLElement | null> =>
	ctx.waitFor<HTMLElement>(GAME.meta)

/** The universe id from the meta element, or null once the page goes away. */
export const gameUniverseId = async (ctx: FeatureContext): Promise<number | null> => {
	const universeId = Number((await gameMeta(ctx))?.dataset["universeId"])
	return isId(universeId) ? universeId : null
}
