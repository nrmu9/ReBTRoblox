import type { TrackedKind } from "@/feat/activity/trackDialog"

// Loaded on demand: the dialogs and charts are only needed once one is opened.

export const openActivity = (...args: Parameters<typeof import("@/feat/activity/dialog").openActivity>) =>
	import("@/feat/activity/dialog").then((module) => module.openActivity(...args))

export const openTracked = (kind: TrackedKind, id: number, name: string, href?: string): void =>
	void import("@/feat/activity/trackDialog").then((module) => module.openTracked(kind, id, name, href))
