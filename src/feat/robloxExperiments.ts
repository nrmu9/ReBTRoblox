import { defineFeature } from "@/core/features/define"
import { injectScript } from "@/core/messaging"
import { isKey } from "@/core/pageInput"
import { recordExperimentPage } from "@/feat/experimentHints"
import { SettingsModal } from "@/feat/settingsModal"

/** Roblox's experiment values as its page reports them, for the settings panel's Experiments page. */
export const robloxExperiments: Record<string, Record<string, unknown>> = {}

export const robloxExperimentsFeature = defineFeature({
	id: "robloxExperiments",
	pages: "www",
	run() {
		injectScript.listen("populateExperiment", (experiment, key, value) => {
			if (!isKey(experiment) || !isKey(key)) {
				return
			}

			robloxExperiments[experiment] ??= {}
			robloxExperiments[experiment][key] = value
			recordExperimentPage(experiment)
			SettingsModal.robloxExperimentsChanged()
		})

		// After the listener: the page can answer during the call.
		injectScript.call("experiments")
	},
})
