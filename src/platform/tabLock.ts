import { backgroundScript } from "@/platform/messaging"

type Task<T> = (held: boolean) => Promise<T>

/** Firefox content scripts can't use Web Locks: the page's lock manager can't read the callback's result. */
const fromBackground = <T>(name: string, task: Task<T>, ifAvailable: boolean): Promise<T> =>
	new Promise<T>((resolve) => {
		let started = false

		// Later answers are the release, or nothing if the background went away.
		backgroundScript.send("tabLock", { name, ifAvailable }, (held) => {
			if (started) {
				return
			}

			started = true
			const run = task(held !== false)

			if (held === true) {
				void run.finally(() => backgroundScript.send("tabUnlock", { name })).catch(() => {})
			}

			resolve(run)
		})
	})

/** Runs task while holding a lock shared by every tab. With ifAvailable, task gets false while another tab holds it. */
export const withTabLock = <T>(name: string, task: Task<T>, { ifAvailable = false } = {}): Promise<T> => {
	if (IS_FIREFOX) {
		return fromBackground(name, task, ifAvailable)
	}

	return typeof navigator.locks?.request === "function"
		? navigator.locks.request(name, { ifAvailable }, (lock) => task(lock !== null))
		: task(true)
}
