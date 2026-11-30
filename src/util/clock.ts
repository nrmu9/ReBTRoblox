import { SETTINGS } from "@/platform/settings"

export const clockFormat = (seconds = false): string =>
	SETTINGS.get("general.twelveHourClock")
		? seconds
			? "h:mm:ss A"
			: "h:mm A"
		: seconds
			? "HH:mm:ss"
			: "HH:mm"
