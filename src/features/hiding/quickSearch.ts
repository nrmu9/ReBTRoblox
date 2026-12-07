import { gameSubject, isHidden, itemSubject } from "@/features/hiding/rules"
import { currentRules } from "@/features/hiding/store"
import type { FoundGame, FoundItem } from "@/features/search/sources"

/** Quick Search asks Roblox itself, so its results are filtered here. */
export const isShownGame = (game: FoundGame): boolean => {
	const rules = currentRules()
	const subject = rules && gameSubject({ universeId: game.universeId, name: game.name })
	return !rules || !subject || !isHidden(rules, subject)
}

export const isShownItem = (item: FoundItem): boolean => {
	const rules = currentRules()
	const subject =
		rules &&
		itemSubject({
			id: item.id,
			itemType: item.bundle ? "Bundle" : "Asset",
			name: item.name,
			creatorTargetId: item.creatorTargetId,
			creatorType: item.creatorType,
		})

	return !rules || !subject || !isHidden(rules, subject)
}
