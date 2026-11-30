import { modifyAngularTemplate } from "@/core/angularTemplates"
import { defineFeature } from "@/core/features/define"
import { html } from "@/core/html"
import { on } from "@/core/events"
import { req, find } from "@/core/query"

const BODY_CLASS = "btr-redesign"

const moveAboutSections = (baseTemplate: HTMLElement, aboutTemplate: HTMLElement) => {
	const tabs = req(baseTemplate, ".rbx-tabs-horizontal")

	// Announcements go above the tabs; events, the shout and the wall stay in About.
	const announcements = find(aboutTemplate, "#group-announcements")
	if (announcements) {
		announcements.removeAttribute("ng-switch-when")
		tabs.before(announcements)
	}

	const games = find(aboutTemplate, "group-games")
	if (games) {
		games.setAttribute("ng-show", `!btrCustomTab.name`)
	}

	const payouts = find(aboutTemplate, "group-payouts")
	if (payouts) {
		payouts.setAttribute("layout", "layout")
		payouts.setAttribute("ng-show", `btrCustomTab.name === "payouts"`)
	}

	// Community posts go below the tabs, on every tab but Posts itself.
	const discovery = find(aboutTemplate, "group-forums-discovery")
	if (discovery) {
		discovery.removeAttribute("ng-switch-when")
		discovery.setAttribute("ng-show", "layout.activeTab !== groupDetailsConstants.tabs.forums")
		tabs.parentElement!.append(discovery)
	}
}

const widenTabs = (template: HTMLElement) => {
	const tab = req(template, ".rbx-tab")

	tab.setAttribute("btr-custom-tab", "btrCustomTab")
	tab.setAttribute(
		"ng-class",
		tab
			.getAttribute("ng-class")!
			.replace(
				/activeTab === tab/,
				"activeTab.state === tab.state && btrCustomTab.name == tab.btrCustomTab",
			),
	)
	tab.setAttribute("ng-click", "btrCustomTab.name = tab.btrCustomTab")

	// it only supports up to 5 tabs by default, so just hardcode width
	tab.setAttribute("style", "width: calc(100% / {{numTabs}});")
}

// Angular reads each template once a document, so they are rewritten once.
let templatesChanged = false

/** Announcements above the tabs, posts below them, and room for a Payouts tab. */
export const groupLayoutFeature = defineFeature({
	id: "groupLayout",
	pages: "groups",
	page: { name: "groupsModifyLayout", eager: true },
	live: false,
	run() {
		if (templatesChanged) {
			return
		}

		templatesChanged = true
		modifyAngularTemplate(["group-base", "group-about"], moveAboutSections)
		modifyAngularTemplate("group-tab", widenTabs)
	},
})

/** A More pill in the header that opens the description. */
export const groupMorePillFeature = defineFeature({
	id: "groupMorePill",
	settings: ["groups.enabled", "groups.modifyLayout"],
	pages: "groups",
	live: false,
	run(ctx) {
		// The "more" link is found when the pill is clicked, as Roblox can draw it again.
		ctx.watch<HTMLElement>(".profile-insights-container", (insights) => {
			const header = insights.closest(".group-profile-header")
			if (!header || find(insights, ".btr-more-pill")) {
				return
			}

			const pill = html<HTMLButtonElement>`<button
				type="button"
				class="flex items-center bg-surface-300 radius-circle text-caption-medium padding-x-medium padding-y-xsmall cursor-pointer profile-insight-pill-button btr-more-pill"
			>
				More
			</button>`

			on(pill, "click", (ev: Event) => {
				ev.preventDefault()
				ev.stopPropagation()
				find<HTMLElement>(header, ".description-more-btn")?.click()
			})

			insights.append(pill)
		})
	},
})

/** The class half of the layout, which follows the setting without a reload. */
export const groupLayoutClassFeature = defineFeature({
	id: "groupLayoutClass",
	settings: "groups.enabled",
	pages: "groups",
	async run(ctx) {
		const body = await ctx.waitFor("body")

		if (!body) {
			return
		}

		const apply = () => body.classList.toggle(BODY_CLASS, ctx.settings.get("groups.modifyLayout"))

		apply()
		ctx.onSettingChange("groups.modifyLayout", apply)
		ctx.signal.addEventListener("abort", () => body.classList.remove(BODY_CLASS), { once: true })
	},
})
