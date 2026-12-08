import { str } from "@/api/check"
import { recordOf } from "@/platform/settings/json"

// Kept pure because the page world applies the same overrides at load.

/** Saved overrides by experiment, then parameter, as JSON text. */
export type SavedExperiments = Record<string, Record<string, string>>

/** general.experiments as stored. */
export const readSavedExperiments = recordOf(recordOf(str))
