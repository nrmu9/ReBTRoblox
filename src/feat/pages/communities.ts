import type { Feature } from "@/core/features/define"
import { bulkLeaveFeature } from "@/feat/groups/bulkLeave"
import { communityStatsFeature } from "@/feat/groups/communityStats"
import { groupHoverPreviewFeature } from "@/feat/groups/hoverPreview"
import { groupLayoutClassFeature, groupLayoutFeature, groupMorePillFeature } from "@/feat/groups/layout"
import { groupLeaveButtonsFeature } from "@/feat/groups/leaveButtons"
import { exactMemberCountsFeature } from "@/feat/groups/memberCounts"
import { pendingTabFeature } from "@/feat/groups/pendingTab"
import { groupTrackMenuFeature } from "@/feat/groups/trackMenu"
import { groupHiddenGamesFeature } from "@/feat/hiddenGames/pages"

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
	exactMemberCountsFeature,
	groupHiddenGamesFeature,
	groupLayoutClassFeature,
] as const satisfies readonly Feature<string, "groups">[]
