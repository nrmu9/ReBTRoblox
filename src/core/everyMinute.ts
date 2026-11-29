import { IS_BACKGROUND_PAGE } from "@/core/env"

// Background work that comes round about once a minute, such as the activity
// checks. Chrome stops an idle service worker, and its timers with it, after
// about 30 seconds, so a minute's timer there never fires: an alarm wakes it
// instead. The Firefox background page never stops, so a timer does there, and
// it has no alarms permission.

const ALARM = "btr-every-minute"

// Earlier versions woke the worker with this one, for the same reason.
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

		// Listened to at once, as the worker starts, or chrome drops the alarm that woke it.
		chrome.alarms.onAlarm.addListener((alarm) => {
			if (alarm.name === ALARM) {
				runAll()
			}
		})
	} else {
		setInterval(runAll, 60e3)
	}
}

/**
 * Runs `task` about once a minute in the background, for as long as the
 * extension runs. It should also run once at startup itself, which on Chrome
 * is every time the worker starts again.
 */
export const everyMinute = (task: () => void): void => {
	tasks.add(task)
}
