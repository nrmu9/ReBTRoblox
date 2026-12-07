import type { Feature } from "@/runtime/define"
import { bulkLeaveFeature } from "@/features/groups/bulkLeave"
import { communityStatsFeature } from "@/features/groups/communityStats"
import { groupHoverPreviewFeature } from "@/features/groups/hoverPreview"
import { groupLayoutClassFeature, groupLayoutFeature, groupMorePillFeature } from "@/features/groups/layout"
import { groupLeaveButtonsFeature } from "@/features/groups/leaveButtons"
import { exactMemberCountsFeature } from "@/features/groups/memberCounts"
import { pendingTabFeature } from "@/features/groups/pendingTab"
import { groupTrackMenuFeature } from "@/features/groups/trackMenu"
import { groupHideMenuFeature } from "@/features/hiding/creatorMenus"
import { groupHiddenGamesFeature } from "@/features/hiddenGames/pages"

// Community pages, run from js/pages/communities.js; each list starts in order.

export const groups = [
	groupHoverPreviewFeature,
	groupLeaveButtonsFeature,
	pendingTabFeature,
	bulkLeaveFeature,
	groupLayoutFeature,
	groupMorePillFeature,
	communityStatsFeature,
	groupTrackMenuFeature,
	groupHideMenuFeature,
	exactMemberCountsFeature,
	groupHiddenGamesFeature,
	groupLayoutClassFeature,
] as const satisfies readonly Feature<string, "groups">[]
