import { html } from "@/dom/html"

/** The mark on a picture ReBTRoblox built itself, so it isn't taken for Roblox's; hint says from what and why. */
export const rebuiltBadge = (hint: string): HTMLElement =>
	html`<span class="btr-outfit-rebuilt" role="img" aria-label="Rebuilt by ReBTRoblox" title="${hint}">
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<path d="M12 2.5l8.5 4.75v9.5L12 21.5l-8.5-4.75v-9.5zM3.5 7.25L12 12l8.5-4.75M12 12v9.5"></path>
		</svg>
	</span>`
