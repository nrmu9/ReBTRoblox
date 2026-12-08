import { defineFeature } from "@/runtime/define"
import { injectScript } from "@/platform/messaging"
import { isKey } from "@/platform/pageInput"
import { recordExperimentPage } from "@/features/settingsPanel/experimentHints"
import { SettingsModal } from "@/features/settingsPanel/settingsModal"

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

		// Called after the listener is added because the page can answer during the call.
		injectScript.call("experiments")
	},
})
