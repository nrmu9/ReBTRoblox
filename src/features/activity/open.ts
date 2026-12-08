import type { TrackedKind } from "@/features/activity/trackDialog"
import { panelStyles } from "@/features/settingsPanel/styles"

// Loaded on demand, as the dialogs and charts are only needed once one is opened.

export const openActivity = (...args: Parameters<typeof import("@/features/activity/dialog").openActivity>) =>
	Promise.all([import("@/features/activity/dialog"), panelStyles()]).then(([module]) =>
		module.openActivity(...args),
	)

export const openTracked = (kind: TrackedKind, id: number, name: string, href?: string): void =>
	void Promise.all([import("@/features/activity/trackDialog"), panelStyles()]).then(([module]) =>
		module.openTracked(kind, id, name, href),
	)

export const openActivityPanel = (
	...args: Parameters<typeof import("@/features/activity/panel").openActivityPanel>
): void =>
	void Promise.all([import("@/features/activity/panel"), panelStyles()]).then(([module]) =>
		module.openActivityPanel(...args),
	)
