import type { TrackedKind } from "@/features/activity/trackDialog"

// Loaded on demand: the dialogs and charts are only needed once one is opened.

export const openActivity = (...args: Parameters<typeof import("@/features/activity/dialog").openActivity>) =>
	import("@/features/activity/dialog").then((module) => module.openActivity(...args))

export const openTracked = (kind: TrackedKind, id: number, name: string, href?: string): void =>
	void import("@/features/activity/trackDialog").then((module) => module.openTracked(kind, id, name, href))
