import { backgroundScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { dateFormat } from "@/util/date"
import type { KeptProfile } from "@/features/activity/state"
import type { UserId } from "@/api/ids"

export const keptOf = async (userId: UserId): Promise<KeptProfile | null> =>
	SETTINGS.get("profile.lastSeen")
		? ((await backgroundScript.ask("activityKept", userId).catch(() => null)) ?? null)
		: null

export const savedOn = (at: number): string => dateFormat(new Date(at), "MMM D, YYYY")
