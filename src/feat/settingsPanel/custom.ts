import { activityRows } from "@/feat/settingsPanel/activity"
import { backupCard, resetAllCard } from "@/feat/settingsPanel/backup"
import type { CustomRowId } from "@/feat/settingsPanel/customRows"
import { errorLogCard } from "@/feat/settingsPanel/errors"
import { experimentRows } from "@/feat/settingsPanel/experiments"
import { homeRowsRow, homeSectionsRow } from "@/feat/settingsPanel/homeRows"
import { navigationEditorRows } from "@/feat/settingsPanel/navigation"
import { robuxToCashRow } from "@/feat/settingsPanel/robuxToCash"
import { unlistedCard } from "@/feat/settingsPanel/unlisted"

/**
 * The markup of each custom row; the setup functions in modal.ts wire it up once the panel is built.
 * A .btr-setting-row joins the card before it, anything else stands on its own.
 */
export const CUSTOM_RENDERERS = {
	robuxToCash: robuxToCashRow,
	navEditor: navigationEditorRows,
	homeSections: homeSectionsRow,
	homeRows: homeRowsRow,
	...activityRows,
	errorLog: errorLogCard,
	unlisted: unlistedCard,
	experiments: experimentRows,
	backups: backupCard,
	resetAll: resetAllCard,
} satisfies Record<CustomRowId, () => HTMLElement | readonly HTMLElement[]>
