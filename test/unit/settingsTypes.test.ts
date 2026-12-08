import { test } from "node:test"
import assert from "node:assert/strict"
import {
	SETTINGS,
	type PageSettings,
	type SettingPath,
	type SettingValue,
	type StoredValue,
} from "@/platform/settings"
import { SHARED_DATA } from "@/platform/sharedData"
import type { ListPath } from "@/features/activity/lists"

// Checked by tsc, which fails if an expected error goes away. The calls themselves never run.
const typeChecks = () => {
	const sort: "default" | "status" | "name" | "recent" = SETTINGS.get("profile.friendSort")
	const on: boolean = SETTINGS.get("profile.instantJoin")
	const text: string = SETTINGS.get("gamedetails.preferredRegion")
	const watched: readonly number[] = SETTINGS.get("profile.watchedUsers")
	const stored: StoredValue<"profile.watchedUsers"> = "[1]"
	const page: string | undefined = ({} as PageSettings).home?.hiddenRows

	SETTINGS.set("gamedetails.showServerRegion", "ping")
	SETTINGS.set("home.hiddenRows", ["1"])
	SETTINGS.onChange("home.hiddenSections", (hidden) => {
		const list: readonly string[] = hidden
		return list
	})
	SETTINGS.onChange("itemdetails.itemPreviewerMode", (mode, isDefault, path) => {
		const known: "always" | "animations" | "never" = mode
		const flag: boolean = isDefault
		const same: "itemdetails.itemPreviewerMode" = path
		return [known, flag, same]
	})

	// @ts-expect-error not a setting
	SETTINGS.get("profile.instantJion")
	// @ts-expect-error a group alone is not a path
	SETTINGS.get("profile")
	// @ts-expect-error a boolean setting takes no string
	SETTINGS.set("profile.instantJoin", "true")
	// @ts-expect-error not one of its validValues
	SETTINGS.set("gamedetails.showServerRegion", "regions")
	// @ts-expect-error a string setting takes no boolean
	SETTINGS.set("gamedetails.preferredRegion", false)
	// @ts-expect-error a JSON setting takes its value, not its text
	SETTINGS.set("home.hiddenRows", "[]")
	// @ts-expect-error a JSON setting's value is not its text
	const asText: string = SETTINGS.get("profile.watchedUsers")
	// @ts-expect-error the callback gets a boolean
	SETTINGS.onChange("profile.instantJoin", (value: string) => value)
	// @ts-expect-error get gives a boolean here
	const wrong: string = SETTINGS.get("profile.enabled")

	const setEither = (path: "profile.instantJoin" | "gamedetails.preferredRegion", lists: ListPath) => {
		// @ts-expect-error a union of paths takes only a value every one of them takes
		SETTINGS.set(path, true)
		// @ts-expect-error watched users and tracked groups hold different ids
		SETTINGS.set(lists, [1])
	}

	const dynamic = ["profile", "instantJoin"].join(".")
	// @ts-expect-error a built path needs hasSetting or getDynamic
	SETTINGS.get(dynamic)

	if (SETTINGS.hasSetting(dynamic)) {
		const narrowed: SettingPath = dynamic
		const value: SettingValue = SETTINGS.get(dynamic)
		return [narrowed, value]
	}

	const loose: boolean | string = SETTINGS.getDynamic(dynamic)
	SETTINGS.setDynamic(dynamic, JSON.parse("true") as unknown)

	return [sort, on, text, watched, stored, page, asText, wrong, loose, setEither]
}

test("the settings types compile (checked by tsc)", () => {
	assert.equal(typeof typeChecks, "function")
})

test("hasSetting knows real paths only", () => {
	assert.ok(SETTINGS.hasSetting("profile.instantJoin"))
	assert.ok(!SETTINGS.hasSetting("profile.instantJion"))
	assert.ok(!SETTINGS.hasSetting("profile"))
	assert.ok(!SETTINGS.hasSetting("toString.x"))
})

const sharedChecks = () => {
	SHARED_DATA.set("blogfeed", [])
	// @ts-expect-error a shared key that doesn't exist
	SHARED_DATA.get("blogFeed")
	// @ts-expect-error the blog feed is a list of posts
	SHARED_DATA.set("blogfeed", "posts")
}

test("the shared data keys are typed (checked by tsc)", () => {
	assert.equal(typeof sharedChecks, "function")
})
