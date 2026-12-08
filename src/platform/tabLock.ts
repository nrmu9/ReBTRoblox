/**
 * Runs task while holding a lock shared by every tab. With ifAvailable, task gets false while another tab
 * holds it. Firefox content scripts go without: the page's lock manager can't read what the callback
 * returns, so the request fails at once while the task runs on.
 */
export const withTabLock = <T>(
	name: string,
	task: (held: boolean) => Promise<T>,
	{ ifAvailable = false } = {},
): Promise<T> =>
	IS_FIREFOX || typeof navigator.locks?.request !== "function"
		? task(true)
		: navigator.locks.request(name, { ifAvailable }, (lock) => task(lock !== null))
