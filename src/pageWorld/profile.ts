import type { InjectedTable } from "@/pageWorld/functions"
import { IS_DEV_MODE } from "@/pageWorld/state"
import { hijackXHR } from "@/pageWorld/hooks"
import { contentScript } from "@/pageWorld/messaging"
import { reactHook } from "@/pageWorld/react"
import { fields, isElement, str } from "@/pageWorld/types"

const isWrapper = (element: unknown) =>
	isElement(element) && !!str(element.props.className)?.startsWith("btr-wrapper-")

const ROBLOX_LINK = /https?:\/\/(?:[\w-]+\.)*roblox\.com(?:\/[^\s<>"']*)?/gi

/** Roblox addresses in an element's text become links, as Roblox's own linkify plugin does. */
const linkifyText = (root: Element) => {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
	const texts: Text[] = []

	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		if (!node.parentElement?.closest("a") && ROBLOX_LINK.test(node.nodeValue ?? "")) {
			texts.push(node as Text)
		}
		ROBLOX_LINK.lastIndex = 0
	}

	for (const text of texts) {
		const value = text.nodeValue ?? ""
		const parts: Node[] = []
		let last = 0

		for (const match of value.matchAll(ROBLOX_LINK)) {
			const link = document.createElement("a")
			link.className = "text-link"
			link.href = match[0]
			link.textContent = match[0]
			parts.push(document.createTextNode(value.slice(last, match.index)), link)
			last = match.index + match[0].length
		}

		parts.push(document.createTextNode(value.slice(last)))
		text.replaceWith(...parts)
	}
}

export const profileFunctions = {
	profile: () => {
		// Always wrapped: this runs before the settings are known.
		reactHook.inject(".currently-wearing-avatar-with-background", (avatar) => {
			const children = avatar[0].props.children

			if (!isWrapper(children)) {
				avatar[0].props.children = reactHook.createElement("div", {
					className: "btr-wrapper-container-Avatar",
					children: reactHook.createElement("div", {
						className: "btr-wrapper-Avatar",
						children,
					}),
				})
			}
		})

		// Roblox dropped the tabs for one long page, .profile-content.
		reactHook.inject(">.profile-tab-content,>.profile-content", (tabContent) => {
			const list = tabContent[0].props.children

			if (!Array.isArray(list)) {
				return
			}

			for (const child of list) {
				// Sections left out by a condition are false or null.
				if (!isElement(child)) {
					continue
				}

				switch (child.key) {
					case "About":
					case "FavoriteExperiences":
					case "Communities":
					case "PlayerBadges":
					case "Statistics":
					case "Experiences":
					case "CreationsModels":
					case "Clothing":
						delete child.props.children
						break
					case "CurrentlyWearing":
					case "Collections":
					case "Friends":
					case "Store":
						// Moving react's own nodes unmounts the profile. The inner wrapper is moved instead.
						if (!isWrapper(child.props.children)) {
							child.props.children = reactHook.createElement("div", {
								className: `btr-wrapper-container-${String(child.key)}`,
								children: reactHook.createElement("div", {
									className: `btr-wrapper-${String(child.key)}`,
									children: child.props.children,
								}),
							})
						}
						break
					default:
						if (IS_DEV_MODE) {
							console.log(`Unknown component '${String(child.key)}'`)
						}
				}
			}
		})

		// On a cold load the content script starts listening after Roblox has answered.
		const profileResponses: Record<string, unknown> = {}

		hijackXHR((request) => {
			if (request.url === "https://apis.roblox.com/profile-platform-api/v1/profiles/get") {
				request.onRead.push((json) => {
					const answer = fields(json)
					const profileId = answer?.["profileId"]

					if (!answer || profileId == null) {
						return
					}

					// Each response carries only a few components.
					const prev = fields(profileResponses[String(profileId)])
					const merged = prev
						? {
								...prev,
								...answer,
								components: {
									...fields(prev["components"]),
									...fields(answer["components"]),
								},
							}
						: answer

					profileResponses[String(profileId)] = merged
					contentScript.send("profileData", merged)
				})
			}
		})

		contentScript.listen("requestProfileData", (profileId: string) => {
			const json = profileResponses[profileId]

			if (json) {
				contentScript.send("profileData", json)
			}
		})
	},
	profileEditPlace: (gameId: number, placeId: number) => {
		Roblox.GameLauncher.editGameInStudio(placeId, gameId)
	},
	linkify: (selector: string) => {
		const elements = document.querySelectorAll(selector)
		const found = window.jQuery?.(elements) as Partial<RobloxJQuery> | undefined

		if (typeof found?.linkify === "function") {
			found.linkify()
			return
		}

		for (const element of elements) {
			linkifyText(element)
		}
	},
} satisfies InjectedTable
