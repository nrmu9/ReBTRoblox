/** "Name - Roblox" as "Name (@username) - Roblox"; unchanged when the two names match. */
export const titleWithUsername = (title: string, displayName: string, username: string): string => {
	const tag = ` (@${username})`

	if (!displayName || !username || displayName === username || !title.startsWith(displayName)) {
		return title
	}

	if (title.startsWith(displayName + tag)) {
		return title
	}

	return displayName + tag + title.slice(displayName.length)
}

/** The title as Roblox had it. */
export const titleWithoutUsername = (title: string, displayName: string, username: string): string =>
	title.startsWith(`${displayName} (@${username})`)
		? displayName + title.slice(`${displayName} (@${username})`.length)
		: title
