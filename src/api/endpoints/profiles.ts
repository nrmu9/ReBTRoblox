import {
	asCount,
	asInt,
	bool,
	dict,
	isId,
	isRecord,
	isoTime,
	list,
	listOf,
	opt,
	shape,
	str,
	type Read,
	type Reader,
} from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import { isUserId, looseAssetId, looseUniverseId, looseUserId, toUserId, type UserId } from "@/api/ids"
import { SECOND } from "@/util/time"

export type EntityType = "Asset" | "Bundle"

/** A protobuf timestamp as ms. Its seconds may come as a string. */
const protoTime: Reader<number> = (value) => {
	const seconds = isRecord(value) ? Number(value["seconds"]) : Number.NaN
	return Number.isFinite(seconds) && seconds > 0 ? seconds * SECOND : null
}

/** A record keyed by user id, as mutual friends come. */
const idKeys: Reader<UserId[]> = (value) =>
	isRecord(value) ? Object.keys(value).map(Number).filter(isUserId) : null

const readInsight = shape({
	insightCase: asInt,
	mutualFriendInsight: opt(shape({ mutualFriends: opt(idKeys, []) })),
	friendRequestOriginInsight: opt(shape({ friendRequestOriginSource: opt(asInt) })),
	friendshipAgeInsight: opt(shape({ friendsSinceDateTime: opt(protoTime) })),
	accountCreationDateInsight: opt(shape({ accountCreatedDateTime: opt(protoTime) })),
	playedTogetherInsight: opt(shape({ mostFrequentUniverseId: opt(looseUniverseId) })),
})

export type ProfileInsight = Read<typeof readInsight>

const readUserInsights = shape({
	targetUser: looseUserId,
	profileInsights: list(readInsight),
})

export type UserInsights = Read<typeof readUserInsights>

const readAbout = shape({
	/** The username. */
	name: opt(str),
	description: opt(str, ""),
	socialLinks: opt(dict(shape({ url: str })), {}),
	nameHistory: opt(list(str), []),
	joinDateTime: opt(isoTime),
})

/** The menu's entries. Roblox sends them flat or in groups. */
const menuEntries: Reader<string[]> = (value) =>
	Array.isArray(value) ? value.flat().filter((entry): entry is string => typeof entry === "string") : null

const readActions = shape({
	buttons: opt(list(shape({ type: str })), []),
	contextual: opt(menuEntries, []),
})

const readHeaderCounts = shape({
	friendsCount: opt(asCount),
	followersCount: opt(asCount),
	followingsCount: opt(asCount),
})

export type HeaderCounts = Read<typeof readHeaderCounts>

const readHeader = shape({
	counts: opt(readHeaderCounts, {}),
	names: opt(shape({ username: opt(str), displayName: opt(str) }), {}),
	isRobloxPlus: opt(bool, false),
})

const readComponents = shape({
	About: opt(readAbout),
	Actions: opt(readActions),
	UserProfileHeader: opt(readHeader),
	Experiences: opt(shape({ experiences: opt(list(shape({ universeId: looseUniverseId })), []) })),
	CurrentlyWearing: opt(shape({ assets: opt(list(shape({ assetId: looseAssetId })), []) })),
})

export type ProfileComponents = Read<typeof readComponents>
export type ProfileComponent = keyof ProfileComponents

/** Roblox's profiles/get answer, with the components the features read. */
export const readProfile = shape({
	profileId: looseUserId,
	components: opt(readComponents, {}),
})

export type ProfileJson = Read<typeof readProfile>

const readProfileDetails = shape({
	userId: looseUserId,
	names: opt(shape({ username: opt(str), combinedName: opt(str) }), {}),
	isVerified: opt(bool, false),
	isDeleted: opt(bool, false),
	hasRobloxSubscription: opt(bool, false),
})

export type ProfileDetails = Read<typeof readProfileDetails>

const readOwners = shape({
	connections: list(shape({ id: looseUserId })),
	totalCount: opt(asCount, 0),
	cursor: opt(str, ""),
})

export type FriendOwners = Read<typeof readOwners>

export const profiles = {
	/** From Roblox's talent service. Most people have no record. */
	idVerification: defineEndpoint({
		url: () => "https://apis.roblox.com/talent/v1/users/verification",
		query: (p: { userIds: readonly UserId[] }) => ({ userIds: p.userIds.join(",") }),
		parse: (json) =>
			listOf(json, "data", (item) =>
				isRecord(item) && isId(item["userId"]) && typeof item["isVerified"] === "boolean"
					? { userId: toUserId(item["userId"]), isVerified: item["isVerified"] }
					: null,
			),
	}),

	/** At most 50 at once. Only friends get an origin and age. */
	insights: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://apis.roblox.com/profile-insights-api/v1/multiProfileInsights",
		body: (p: { userIds: readonly UserId[]; rankingStrategy: string }) => ({
			userIds: p.userIds.map(String),
			rankingStrategy: p.rankingStrategy,
		}),
		parse: (json) => listOf(json, "userInsights", readUserInsights),
	}),

	/** Some components are left out for viewers the user blocked. */
	components: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://apis.roblox.com/profile-platform-api/v1/profiles/get",
		body: (p: { userId: UserId; components: readonly ProfileComponent[] }) => ({
			profileId: String(p.userId),
			profileType: "User",
			components: p.components.map((component) => ({ component })),
		}),
		parse: readProfile,
	}),

	/** Names, verification and Roblox Plus. `fields` takes Roblox's field names. */
	details: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://apis.roblox.com/user-profile-api/v1/user/profiles/get-profiles",
		body: (p: { userIds: readonly UserId[]; fields: readonly string[] }) => ({
			userIds: p.userIds,
			fields: p.fields,
		}),
		parse: (json) => listOf(json, "profileDetails", readProfileDetails),
	}),

	friendOwners: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://apis.roblox.com/social-proof-api/v1/social-proof/entity/connections",
		body: (p: { type: EntityType; id: number; cursor?: string }) => ({
			entityType: p.type,
			entityId: p.id,
			connectionType: "Friend",
			...(p.cursor && { cursor: p.cursor }),
		}),
		parse: readOwners,
	}),
}
