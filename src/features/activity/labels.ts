import {
	isPeopleEvent,
	type ActivityEvent,
	type PeopleEvent,
	type PeopleKind,
	type PeopleReason,
	type ProfileField,
} from "@/features/activity/events"

/** What happened, read after the person's name. */
export const peopleLabel = ({ kind, field }: PeopleEvent, isOwn: boolean): string =>
	field === "banned"
		? "Account banned"
		: field === "deleted"
			? "Account deleted"
			: peopleKindLabel(kind, field, isOwn)

const peopleKindLabel = (kind: PeopleKind, field: PeopleReason | undefined, isOwn: boolean) =>
	(
		({
			requestReceived: "Sent you a request",
			requestSent: "You sent a request",
			// "them", "byYou" and "byThem" were guessed from the request's direction, not known.
			requestDeclined:
				field === "you"
					? "You declined"
					: field === "canceled"
						? "You canceled"
						: field === "them" || field === "byThem"
							? "Your request ended"
							: field === "blockedYou"
								? "Blocked you"
								: field === "blockedByYou"
									? "You blocked them"
									: field === "ended" || field === "byYou"
										? "Their request ended"
										: "Request ended",
			friendAdded:
				field === "you"
					? "You accepted"
					: field === "them"
						? "Accepted your request"
						: "Friend added",
			friendRemoved:
				field === "you"
					? "You unfriended"
					: field === "blockedYou"
						? "Blocked you"
						: field === "blockedByYou"
							? "You blocked them"
							: field === "unsure"
								? "Removed or unavailable"
								: isOwn
									? "No longer friends"
									: "Friend removed",
			friendHidden: "Unavailable in friend list",
			friendShown: field === "unsure" ? "Now in friend list" : "Back in friend list",
			followerAdded: isOwn ? "Followed you" : "Followed them",
			followerRemoved: isOwn ? "Unfollowed you" : "Unfollowed them",
			followingAdded: isOwn ? "You followed" : "They followed",
			followingRemoved: isOwn ? "You unfollowed" : "They unfollowed",
		}) satisfies Record<PeopleKind, string>
	)[kind]

const count = (n: number) => n.toLocaleString("en-US")

// "#" is the count. The optional last two forms are for someone else's log.
const BURST_LABELS: Partial<
	Record<PeopleKind | ProfileField, readonly [string, string] | readonly [string, string, string, string]>
> = {
	followerAdded: ["# new follower", "# new followers"],
	followerRemoved: ["# unfollowed you", "# unfollowed you", "# unfollowed them", "# unfollowed them"],
	followingAdded: [
		"You followed # person",
		"You followed # people",
		"They followed # person",
		"They followed # people",
	],
	followingRemoved: [
		"You unfollowed # person",
		"You unfollowed # people",
		"They unfollowed # person",
		"They unfollowed # people",
	],
	friendAdded: ["# friend added", "# friends added"],
	friendRemoved: ["# friend removed", "# friends removed"],
	friendHidden: ["# friend unavailable", "# friends unavailable"],
	friendShown: ["# friend back in the list", "# friends back in the list"],
	requestReceived: ["# friend request received", "# friend requests received"],
	requestSent: ["# friend request sent", "# friend requests sent"],
	requestDeclined: ["# friend request ended", "# friend requests ended"],
	badge: ["# badge earned", "# badges earned"],
	favoriteAdded: ["# favorite added", "# favorites added"],
	favoriteRemoved: ["# favorite removed", "# favorites removed"],
	groupJoined: ["Joined # community", "Joined # communities"],
	groupLeft: ["No longer in # community", "No longer in # communities"],
	avatar: ["# avatar change", "# avatar changes"],
}

export const burstLabel = (event: ActivityEvent, n: number, isOwn: boolean): string => {
	const forms = isPeopleEvent(event)
		? BURST_LABELS[event.kind]
		: event.kind === "profileChanged"
			? BURST_LABELS[event.field]
			: undefined

	if (!forms) {
		return `${count(n)} changes`
	}

	const [one, many] = !isOwn && forms.length === 4 ? [forms[2], forms[3]] : [forms[0], forms[1]]
	return (n === 1 ? one : many).replace("#", count(n))
}

export const namesLine = (names: string[], total = names.length, shown = 2): string => {
	if (total <= shown) {
		return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "")
	}

	const rest = total - shown
	return `${names.slice(0, shown).join(", ")} and ${count(rest)} ${rest === 1 ? "other" : "others"}`
}
