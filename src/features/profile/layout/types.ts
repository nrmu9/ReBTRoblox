import type { FeatureContext } from "@/runtime/define"
import type { UserId } from "@/api/ids"

/** One profile drawn in ReBTRoblox's layout. */
export interface Layout {
	ctx: FeatureContext
	userId: UserId
	/** The id as the address has it, which is how the page's profile data is keyed. */
	profileId: string
	/** Ours, put after Roblox's. */
	root: HTMLElement
	/** Roblox's .profile-platform-container. */
	platform: HTMLElement
	classic: boolean
}
