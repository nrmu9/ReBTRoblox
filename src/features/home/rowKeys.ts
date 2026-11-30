/** Home rows seen so far, by id, with the title and subtitle Roblox gave them. */
export const HOME_ROWS_KEY = "homeRows"

/** Home section kinds seen so far, each with an example title. */
export const HOME_SECTIONS_KEY = "homeSections"

export const sectionLabel = (key: string) =>
	key === "friends"
		? "Friends"
		: key === "feed:hero-unit"
			? "Banners"
			: `${key
					.slice(5)
					.replace(/-/g, " ")
					.replace(/^\w/, (letter) => letter.toUpperCase())}`
