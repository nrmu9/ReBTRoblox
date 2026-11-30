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

export const playabilityText = (status: unknown, displayText?: unknown): string => {
	if (typeof displayText === "string" && displayText.trim()) {
		return displayText.trim()
	}

	return (typeof status === "string" && PLAYABILITY_TEXT[status]) || UNKNOWN_STATUS
}

const MODERATED = new Set(["GameUnapproved", "UnderReview", "ContextualPlayabilityGeneral"])

export const isModeratedStatus = (status: unknown): boolean =>
	typeof status === "string" && MODERATED.has(status)

/** Statuses that mean only some people may join: the game is private to the rest. */
const isPrivateStatus = (status: unknown): boolean =>
	status === "UniverseRootPlaceIsPrivate" ||
	(typeof status === "string" && status.startsWith("InsufficientPermission"))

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

/** A share that rounds to 0.0% but isn't none, as "0.0%" reads like no one has it. */
export const shortPercent = (percent: number): string =>
	percent > 0 && percent < 0.05 ? "<0.1%" : `${percent.toFixed(1)}%`

export const badgeRarity = (winRatePercentage: number): string => {
	const percent = Number.isFinite(winRatePercentage) ? Math.max(0, winRatePercentage) : 0
	const label = RARITY.find(([min]) => percent >= min)?.[1] ?? "Impossible"
	return `${shortPercent(percent)} (${label})`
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

export const gamePlaceId = (path: string): number | null => idFrom(GAME_PATH, path)

export const privateGamePlaceId = (path: string): number | null => idFrom(PRIVATE_GAME_PATH, path)

export const localePrefix = (path: string): string => new RegExp(`^${LOCALE}(?=/)`, "i").exec(path)?.[0] ?? ""

export const privateGamePath = (placeId: number, currentPath = ""): string =>
	`${localePrefix(currentPath)}/private-games/${placeId}`
