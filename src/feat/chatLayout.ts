import { defineFeature, type FeatureContext } from "@/core/features/define"

const apply = ({ settings }: FeatureContext) => {
	const hidden = settings.get("general.hideChat")
	const minimized = !hidden && settings.get("general.smallChatButton")

	document.body?.classList.toggle("btr-hide-chat", hidden)
	document.body?.classList.toggle("btr-minimize-chat", minimized)
}

/** Open chats sit against the full width even when the list collapses, and :has() can't nest. */
const watchCollapse = (ctx: FeatureContext, root: HTMLElement) => {
	const update = () => {
		const list = root.querySelector(":scope > section")
		root.classList.toggle("btr-chat-collapsed", !!list && list.childElementCount < 2)
	}

	ctx.observe(root, { childList: true, subtree: true }, update)
	update()
}

/** Hides or shrinks Roblox's chat button by body classes, which css reads. */
export const chatLayoutFeature = defineFeature({
	id: "chatLayout",
	pages: "www",
	run(ctx) {
		void ctx.waitFor("body #chat-container").then((container) => container && apply(ctx))

		ctx.watch<HTMLElement>("body .react-chat-root", (root) => {
			apply(ctx)
			watchCollapse(ctx, root)
		})

		ctx.onSettingChange("general.hideChat", () => apply(ctx))
		ctx.onSettingChange("general.smallChatButton", () => apply(ctx))

		apply(ctx)
	},
})
