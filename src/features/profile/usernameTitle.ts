import { defineFeature } from "@/runtime/define"
import { api, orNull } from "@/api"
import { titleWithUsername, titleWithoutUsername } from "@/features/profile/titleName"

/** Adds the username to the tab title on profiles. */
export const usernameTitleFeature = defineFeature({
	id: "usernameTitle",
	settings: "profile.usernameInTitle",
	pages: "profile",
	async run({ params, observe, signal }) {
		const userId = Number.parseInt(params[0] ?? "", 10)
		const user = Number.isSafeInteger(userId) ? await orNull(api.users.byId({ userId })) : null

		if (!user || signal.aborted) {
			return
		}

		const apply = () => {
			const title = titleWithUsername(document.title, user.displayName, user.name)

			if (title !== document.title) {
				document.title = title
			}
		}

		apply()

		// The page can set its title again, as a client-side page change does.
		observe(document.head, { childList: true, subtree: true, characterData: true }, apply)

		signal.addEventListener(
			"abort",
			() => (document.title = titleWithoutUsername(document.title, user.displayName, user.name)),
			{ once: true },
		)
	},
})
