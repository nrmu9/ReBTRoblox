import { SETTINGS } from "@/platform/settings"
import { MINUTE } from "@/util/time"

// Chrome kills an idle worker and its timers after ~30s. Firefox has no alarms permission.

const ALARM = "btr-every-minute"

const OLD_ALARMS = ["btr-presence-live"]

const tasks = new Set<() => void>()

const runTasks = () => {
	for (const task of tasks) {
		try {
			task()
		} catch (err) {
			console.error(err)
		}
	}
}

// The alarm can wake a cold worker before its settings are loaded, and tasks read settings.
const runAll = () => SETTINGS.load(runTasks)

if (__BACKGROUND__) {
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
		setInterval(runAll, MINUTE)
	}
}

/** Callers should also run `task` at startup, which on Chrome is every worker restart. */
export const everyMinute = (task: () => void): void => {
	tasks.add(task)
}
