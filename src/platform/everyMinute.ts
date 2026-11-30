import { IS_BACKGROUND_PAGE } from "@/platform/env"

// Chrome kills an idle worker and its timers after ~30s; Firefox has no alarms permission.

const ALARM = "btr-every-minute"

const OLD_ALARMS = ["btr-presence-live"]

const tasks = new Set<() => void>()

const runAll = () => {
	for (const task of tasks) {
		try {
			task()
		} catch (err) {
			console.error(err)
		}
	}
}

if (IS_BACKGROUND_PAGE) {
	if (__MV3__) {
		void chrome.alarms.create(ALARM, { periodInMinutes: 1 })

		for (const name of OLD_ALARMS) {
			void chrome.alarms.clear(name)
		}

		// Must be added synchronously at worker start, or Chrome drops the alarm that woke it.
		chrome.alarms.onAlarm.addListener((alarm) => {
			if (alarm.name === ALARM) {
				runAll()
			}
		})
	} else {
		setInterval(runAll, 60e3)
	}
}

/** Callers should also run `task` at startup, which on Chrome is every worker restart. */
export const everyMinute = (task: () => void): void => {
	tasks.add(task)
}
