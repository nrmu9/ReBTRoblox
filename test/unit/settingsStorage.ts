// Import before anything that reads chrome.storage: a local area that keeps what is written and reports changes.

type ChangeListener = (
	changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
	area: string,
) => void

/** As an older build saved it; the settings start loading the moment they are imported. */
export const stored: Record<string, unknown> = {
	btrSettings: {
		format: 3,
		values: {
			"create.enabled": { v: false },
			"profile.instantJoin": { v: false },
			"gamedetails.showServerRegion": { v: "ping" },
			"profile.friendSort": { v: "purple" },
			"profile.watchedUsers": { v: "[1]" },
			"gone.setting": { v: true },
		},
		savedAt: 1,
	},
}
export const writes: Record<string, unknown>[] = []
const changeListeners: ChangeListener[] = []

const copy = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T))

/** Writes as another tab or browser sync would, so only the change event reports it. */
export const writeExternally = (items: Record<string, unknown>) => {
	const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {}

	for (const [key, value] of Object.entries(items)) {
		changes[key] = { oldValue: copy(stored[key]), newValue: copy(value) }
		stored[key] = copy(value)
	}

	for (const fn of changeListeners) {
		fn(changes, "local")
	}
}

const local = {
	get(keys: string | string[], done: (items: Record<string, unknown>) => void) {
		const wanted = typeof keys === "string" ? [keys] : keys
		done(Object.fromEntries(wanted.filter((key) => key in stored).map((key) => [key, copy(stored[key])])))
	},
	set(items: Record<string, unknown>, done?: () => void) {
		writes.push(copy(items))
		writeExternally(items)
		done?.()
	},
	remove(_keys: string | string[], done?: () => void) {
		done?.()
	},
}

Object.assign(chrome.storage, {
	local,
	onChanged: {
		addListener: (fn: ChangeListener) => changeListeners.push(fn),
		removeListener() {},
	},
})
