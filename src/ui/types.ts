/** The extension's own class names for hooks and css. Roblox's utility classes come from each builder's typed options. */
export type BtrClass = `btr-${string}`

/** Roblox's spacing steps, as used by its gap and padding classes. */
export type Space = "xsmall" | "small" | "medium" | "large" | "xlarge"

/** Roblox icon names known to exist on the site. */
export type IconName =
	| "bell"
	| "check"
	| "chevron-large-left"
	| "chevron-large-right"
	| "circle-i"
	| "circle-play"
	| "circle-slash"
	| "circle-x"
	| "clock"
	| "controller"
	| "globe-simplified"
	| "magnifying-glass"
	| "person"
	| "play-large"
	| "robux"
	| "roblox-plus"
	| "shield-check"
	| "tag"
	| "three-dots-horizontal"
	| "triangle-exclamation"
	| "two-people"
	| "verified-check"
	| "x"

export type Icon = `${"regular" | "filled"}-${IconName}`

/** The sizes Roblox's icon tokens come in. */
export type IconSize = "small" | "medium" | "large"

export const iconClass = (icon: Icon, size: IconSize): string =>
	`icon icon-${icon} size-[var(--icon-size-${size})]`
