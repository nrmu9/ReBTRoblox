import type { InjectedTable } from "@/entries/inject/functions"
import { IS_DEV_MODE } from "@/entries/inject/state"
import { hijackXHR } from "@/entries/inject/hooks"
import { contentScript } from "@/entries/inject/messaging"
import { reactHook } from "@/entries/inject/react"
export const profileFunctions = {
	profile: () => {
		// Always wrapped: this runs before the settings are known.
		reactHook.inject(".currently-wearing-avatar-with-background", (avatar: any) => {
			const children = avatar[0].props.children

			if (!children?.props?.className?.startsWith("btr-wrapper-")) {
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
		reactHook.inject(">.profile-tab-content,>.profile-content", (tabContent: any) => {
			if (!Array.isArray(tabContent[0].props.children)) {
				return
			}

			for (const child of tabContent[0].props.children) {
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
						// Moving react's own nodes unmounts the profile; the inner wrapper is moved instead.
						if (!child.props.children?.props?.className?.startsWith("btr-wrapper-")) {
							child.props.children = reactHook.createElement("div", {
								className: `btr-wrapper-container-${child.key}`,
								children: reactHook.createElement("div", {
									className: `btr-wrapper-${child.key}`,
									children: child.props.children,
								}),
							})
						}
						break
					default:
						if (IS_DEV_MODE) {
							console.log(`Unknown component '${child.key}'`)
						}
				}
			}
		})

		// On a cold load the content script starts listening after Roblox has answered.
		const profileResponses: Record<string, unknown> = {}

		hijackXHR((request: any) => {
			if (request.url === "https://apis.roblox.com/profile-platform-api/v1/profiles/get") {
				request.onResponse.push((json: any) => {
					if (json?.profileId == null) {
						return
					}

					// Each response carries only a few components.
					const prev: any = profileResponses[json.profileId]
					const merged = prev
						? { ...prev, ...json, components: { ...prev.components, ...json.components } }
						: json

					profileResponses[json.profileId] = merged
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
	profilePlayGame: (placeId: number) => {
		Roblox.GameLauncher.joinMultiplayerGame(placeId, true)
	},
	profileEditPlace: (gameId: number, placeId: number) => {
		Roblox.GameLauncher.editGameInStudio(placeId, gameId)
	},
} satisfies InjectedTable
