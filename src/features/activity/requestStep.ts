// Roblox can send an event twice, and its list can lag it so the first direction is wrong.

export type RequestDirection = "received" | "sent"

export const requestStep = (
	before: RequestDirection | undefined,
	now: RequestDirection,
): "log" | "correct" | "skip" => (!before ? "log" : before !== now ? "correct" : "skip")
