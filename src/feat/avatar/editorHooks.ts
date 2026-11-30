import { defineFeature } from "@/core/features/define"

/** The Advanced link next to Redraw, which opens the editor's own advanced accessories dialog. */
export const avatarHooksFeature = defineFeature({
	id: "avatarHooks",
	settings: "avatar.enabled",
	pages: "avatar",
	page: { name: "avatar", eager: true },
})

const STICKY_CLASS = "btr-sticky-avatar"

/** Keeps the avatar in view while the item list scrolls (css/avatar.css). */
export const stickyAvatarFeature = defineFeature({
	id: "stickyAvatar",
	settings: ["avatar.enabled", "avatar.stickyPreview"],
	pages: "avatar",
	run({ signal }) {
		document.documentElement.classList.add(STICKY_CLASS)
		signal.addEventListener("abort", () => document.documentElement.classList.remove(STICKY_CLASS), {
			once: true,
		})
	},
})
