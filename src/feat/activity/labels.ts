import type { ActivityEvent } from "@/feat/activity/store"

/** What happened, read after the person's name. */
export const peopleLabel = ({ kind, field }: ActivityEvent, isOwn: boolean) =>
	({
		requestReceived: "Sent you a request",
		requestSent: "You sent a request",
		// Older "byYou" and "byThem" were guessed from the request's direction, not known.
		requestDeclined:
			field === "you"
				? "You declined"
				: field === "them" || field === "byThem"
					? "Declined your request"
					: field === "blockedYou"
						? "Blocked you"
						: field === "blockedByYou"
							? "You blocked them"
							: field === "ended" || field === "byYou"
								? "Their request ended"
								: "Request ended",
		friendAdded:
			field === "you" ? "You accepted" : field === "them" ? "Accepted your request" : "Friend added",
		friendRemoved:
			field === "you"
				? "You unfriended"
				: field === "blockedYou"
					? "Blocked you"
					: field === "blockedByYou"
						? "You blocked them"
						: isOwn
							? "No longer friends"
							: "Friend removed",
		followerAdded: isOwn ? "Followed you" : "Followed them",
		followerRemoved: isOwn ? "Unfollowed you" : "Unfollowed them",
		followingAdded: isOwn ? "You followed" : "They followed",
		followingRemoved: isOwn ? "You unfollowed" : "They unfollowed",
	})[kind as string] ?? kind
