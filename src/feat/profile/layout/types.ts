import type { FeatureContext } from "@/core/features/define"

/** One profile drawn in ReBTRoblox's layout. */
export interface Layout {
	ctx: FeatureContext
	userId: number
	/** The id as the address has it, which is how the page's profile data is keyed. */
	profileId: string
	/** Ours, put after Roblox's. */
	root: HTMLElement
	/** Roblox's .profile-platform-container. */
	platform: HTMLElement
	classic: boolean
}
