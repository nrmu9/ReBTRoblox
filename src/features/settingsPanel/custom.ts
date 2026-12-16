import { activityRows } from "@/features/settingsPanel/activity"
import { bookmarkListsRow } from "@/features/settingsPanel/bookmarkLists"
import { backupCard, resetAllCard } from "@/features/settingsPanel/backup"
import { cardButtonsRow } from "@/features/settingsPanel/cardButtons"
import type { CustomRowId } from "@/features/settingsPanel/customRows"
import { errorLogCard } from "@/features/settingsPanel/errors"
import { experimentRows } from "@/features/settingsPanel/experiments"
import { friendLabelsRows } from "@/features/settingsPanel/friendLabels"
import { hidingRows } from "@/features/settingsPanel/hiding"
import { homeRowsRow, homeSectionsRow } from "@/features/settingsPanel/homeRows"
import { navigationEditorRows } from "@/features/settingsPanel/navigation"
import { robuxToCashRow } from "@/features/settingsPanel/robuxToCash"
import { unlistedCard } from "@/features/settingsPanel/unlisted"

/**
 * The markup of each custom row. The setup functions in modal.ts wire it up once the panel is built.
 * A .btr-setting-row joins the card before it. Anything else stands on its own.
 */
export const CUSTOM_RENDERERS = {
	robuxToCash: robuxToCashRow,
	...hidingRows,
	cardButtons: cardButtonsRow,
	bookmarkLists: bookmarkListsRow,
	navEditor: navigationEditorRows,
	homeSections: homeSectionsRow,
	homeRows: homeRowsRow,
	friendLabels: friendLabelsRows,
	...activityRows,
	errorLog: errorLogCard,
	unlisted: unlistedCard,
	experiments: experimentRows,
	backups: backupCard,
	resetAll: resetAllCard,
} satisfies Record<CustomRowId, () => HTMLElement | readonly HTMLElement[]>
