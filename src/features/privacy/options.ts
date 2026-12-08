import { field, isRecord } from "@/api/check"
import { isRateLimited } from "@/api/http"

// Roblox's own wording for each value, from its Privacy settings page.
const AUDIENCE = {
	AllUsers: "Everyone",
	FriendsFollowingAndFollowers: "Friends, followers & people I follow",
	FriendsAndFollowing: "Friends & people I follow",
	Friends: "Friends",
	TrustedFriends: "Trusted friends",
	NoOne: "No one",
}

// The join setting names the same audiences differently.
const JOIN_AUDIENCE = {
	All: "Everyone",
	Followers: "Friends, followers & people I follow",
	Following: "Friends & people I follow",
	Friends: "Friends",
	TrustedFriends: "Trusted friends",
	NoOne: "No one",
}

export const PRIVACY_SETTINGS = [
	{ key: "whoCanSeeMyOnlineStatus", title: "Online status", labels: AUDIENCE },
	{ key: "whoCanJoinMeInExperiences", title: "Who can join you", labels: JOIN_AUDIENCE },
	{ key: "privateServerPrivacy", title: "Private server invites", labels: AUDIENCE },
	{ key: "whoCanSeeMyInventory", title: "Inventory visibility", labels: AUDIENCE },
] as const satisfies readonly { key: string; title: string; labels: Record<string, string> }[]

export type PrivacyKey = (typeof PRIVACY_SETTINGS)[number]["key"]

export interface PrivacyChoice {
	value: string
	label: string
	/** Why this value needs more than a click, or null. */
	locked: string | null
}

export interface PrivacyState {
	key: PrivacyKey
	title: string
	value: string
	choices: PrivacyChoice[]
	/** Set when no other value can be picked here. */
	locked: string | null
}

const CAN_SET = new Set(["None", "SelfUpdateSetting"])

const LOCK_REASONS: Record<string, string> = {
	ParentalConsent: "Needs a parent's permission",
	ParentConsentInherited: "Needs a parent's permission",
	VpcForFae: "Needs a parent's permission",
	FacialAgeEstimation: "Needs an age check",
	IdVerification: "Needs an age check",
	ContentAgeRestrictionVerification: "Needs an age check",
	AgeCheckPending: "Your age check is still pending",
}

const CANT_CHANGE = "Can't be changed on your account"

// Roblox marks values ruled out by a narrower setting as Inherited. Joins can't be wider than online status, for example.
const INHERITED_FROM: Partial<Record<PrivacyKey, string>> = {
	whoCanJoinMeInExperiences: "Limited by your online status",
}

export const lockReason = (requirement: unknown, key?: PrivacyKey): string | null => {
	if (requirement === undefined || requirement === null || CAN_SET.has(String(requirement))) {
		return null
	}

	if (requirement === "Inherited") {
		return (key && INHERITED_FROM[key]) || "Limited by another privacy setting"
	}

	return LOCK_REASONS[String(requirement)] ?? CANT_CHANGE
}

export const valueLabel = (key: PrivacyKey, value: string): string => {
	const labels: Record<string, string> =
		PRIVACY_SETTINGS.find((setting) => setting.key === key)?.labels ?? {}
	return labels[value] ?? value.replace(/([a-z])([A-Z])/g, "$1 $2")
}

/** Skips settings Roblox leaves out or sends without a value. */
export const readPrivacy = (json: unknown): PrivacyState[] => {
	if (!isRecord(json)) {
		return []
	}

	return PRIVACY_SETTINGS.flatMap((setting): PrivacyState[] => {
		const entry = json[setting.key]
		const value = field(entry, "currentValue")
		const options = field(entry, "options")

		if (typeof value !== "string" || !value) {
			return []
		}

		const labels: Record<string, string> = setting.labels
		const offered = new Map<string, unknown>()

		for (const option of Array.isArray(options) ? options : []) {
			const optionValue = field(option, "option", "optionValue")
			if (typeof optionValue === "string") {
				offered.set(optionValue, field(option, "requirement"))
			}
		}

		// Keeps the labels' order, which follows Roblox's page. Values without a label are dropped.
		const choices = Object.entries(labels)
			.filter(([choice]) => offered.has(choice))
			.map(([choice, label]) => ({
				value: choice,
				label,
				locked: choice === value ? null : lockReason(offered.get(choice), setting.key),
			}))

		const others = choices.filter((choice) => choice.value !== value)
		const open = others.some((choice) => !choice.locked)

		return [
			{
				key: setting.key,
				title: setting.title,
				value,
				choices,
				locked: open ? null : (others.find((choice) => choice.locked)?.locked ?? CANT_CHANGE),
			},
		]
	})
}

/** Prefers Roblox's own error text so a refusal says why. */
export const saveError = (status: number, json: unknown): string => {
	const errors = field(json, "errors")
	const message = Array.isArray(errors) ? field(errors[0], "message") : undefined

	// Some changes need a challenge like 2-step verification that only Roblox's own page can run.
	if (typeof message === "string" && /challenge/i.test(message)) {
		return "Roblox wants you to confirm this in its Privacy settings"
	}

	if (typeof message === "string" && message.trim()) {
		return message.trim()
	}

	if (isRateLimited(status)) {
		return "Too many changes. Try again in a moment"
	}

	return status ? `Roblox answered ${status}` : "Couldn't reach Roblox"
}
