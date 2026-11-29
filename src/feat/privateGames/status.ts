// Pure helpers for the private game pages: what Roblox's playability statuses
// mean, badge rarity, and the place id in a game address.

/** What each of Roblox's playability statuses means, worded for the page. */
const PLAYABILITY_TEXT: Record<string, string> = {
	UnplayableOtherReason: "This experience is unavailable",
	Playable: "This experience is playable",
	GuestProhibited: "Guests can't join this experience",
	GameUnapproved: "This experience was moderated for breaking Roblox's Community Standards",
	IncorrectConfiguration: "This experience is set up incorrectly",
	UniverseRootPlaceIsPrivate: "This experience is private",
	InsufficientPermissionFriendsOnly: "Only the creator's friends can join this experience",
	InsufficientPermissionGroupOnly: "Only community members can join this experience",
	InsufficientPermissionEditorsOnly: "This experience is private",
	InsufficientPermissionPlayTestersOnly: "Only testers can join this experience",
	DeviceRestricted: "This experience isn't available on this device",
	UnderReview: "This experience is under review for possibly breaking Roblox's Community Standards",
	PurchaseRequired: "This experience needs to be bought to play",
	AccountRestricted: "Your account is restricted",
	TemporarilyUnavailable: "This experience is unavailable for now",
	PlaceHasNoPublishedVersion: "This experience has never been published",
	ComplianceBlocked: "This experience is blocked for compliance reasons",
	ContextualPlayabilityRegionalAvailability: "This experience isn't available in your region",
	ContextualPlayabilityRegionalCompliance: "This experience is blocked in your region",
	ContextualPlayabilityAgeRecommendationParentalControls:
		"This experience is restricted by parental controls",
	ContextualPlayabilityExperienceBlockedParentalControls: "This experience is blocked by parental controls",
	ContextualPlayabilityAgeGated: "This experience is age restricted",
	ContextualPlayabilityUnverifiedSeventeenPlusUser: "Verify your age to join this experience",
	FiatPurchaseRequired: "This experience needs to be bought to play",
	FiatPurchaseDeviceRestricted: "This experience can't be bought on this device",
	ContextualPlayabilityUnrated: "This experience is unrated",
	ContextualPlayabilityAgeGatedByDescriptor: "This experience is age restricted",
	ContextualPlayabilityGeneral: "This experience was moderated for an inaccurate maturity rating",
}

const UNKNOWN_STATUS = "This experience is unavailable"

/**
 * Roblox's reason a game can't be played, as a sentence: its own text when it
 * gives one, else ours for the status.
 */
export const playabilityText = (status: unknown, displayText?: unknown): string => {
	if (typeof displayText === "string" && displayText.trim()) {
		return displayText.trim()
	}

	return (typeof status === "string" && PLAYABILITY_TEXT[status]) || UNKNOWN_STATUS
}

/** The statuses Roblox gives a game moderation took down or is looking at. */
const MODERATED = new Set(["GameUnapproved", "UnderReview", "ContextualPlayabilityGeneral"])

export const isModeratedStatus = (status: unknown): boolean =>
	typeof status === "string" && MODERATED.has(status)

/** Statuses that mean only some people may join: the game is private to the rest. */
const isPrivateStatus = (status: unknown): boolean =>
	status === "UniverseRootPlaceIsPrivate" ||
	(typeof status === "string" && status.startsWith("InsufficientPermission"))

/** Roblox's icon for a status: a lock for private games, a warning for moderated ones. */
export const statusIcon = (status: unknown): string =>
	isModeratedStatus(status)
		? "icon-regular-triangle-exclamation"
		: isPrivateStatus(status)
			? "icon-regular-lock-closed"
			: "icon-regular-circle-i"

/** Roblox's names for how rare a badge is, by the share of players who won it, highest first. */
const RARITY = [
	[90, "Freebie"],
	[80, "Cake Walk"],
	[50, "Easy"],
	[30, "Moderate"],
	[20, "Challenging"],
	[10, "Hard"],
	[5, "Extreme"],
	[1, "Insane"],
] as const

/** A badge's rarity as Roblox's game pages show it, such as "12.5% (Hard)". */
export const badgeRarity = (winRatePercentage: number): string => {
	const percent = Number.isFinite(winRatePercentage) ? Math.max(0, winRatePercentage) : 0
	const label = RARITY.find(([min]) => percent >= min)?.[1] ?? "Impossible"
	return `${percent.toFixed(1)}% (${label})`
}

// Roblox puts a locale in front of some addresses: /de/games/1, /pt-br/games/1.
const LOCALE = String.raw`(?:/[a-z]{2}(?:-[a-z]{2,3})?)?`

const gamePath = (section: string) => new RegExp(`^${LOCALE}/${section}/(\\d+)(?:/|$)`, "i")

const GAME_PATH = gamePath("games")
const PRIVATE_GAME_PATH = gamePath("private-games")

const idFrom = (pattern: RegExp, path: string): number | null => {
	const id = Number(pattern.exec(path)?.[1])
	return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** The place in a game page's path, /games/<placeId>/..., with or without a locale. */
export const gamePlaceId = (path: string): number | null => idFrom(GAME_PATH, path)

/** The place in one of our private game pages' path, /private-games/<placeId>/... */
export const privateGamePlaceId = (path: string): number | null => idFrom(PRIVATE_GAME_PATH, path)

/** The locale part of a path, "/de" or "", so a page we send you to keeps your language. */
export const localePrefix = (path: string): string => new RegExp(`^${LOCALE}(?=/)`, "i").exec(path)?.[0] ?? ""

/** Where we draw a place's page. */
export const privateGamePath = (placeId: number, currentPath = ""): string =>
	`${localePrefix(currentPath)}/private-games/${placeId}`
