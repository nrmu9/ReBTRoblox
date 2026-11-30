import { isId, isRecord, listOf } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

// Read-only POSTs whose answers the features parse themselves.

const record = (json: unknown) => (isRecord(json) ? json : null)

export type EntityType = "Asset" | "Bundle"

export const profiles = {
	/** Whether Roblox's talent service verified each one's id; most people have no record. */
	idVerification: defineEndpoint({
		url: () => "https://apis.roblox.com/talent/v1/users/verification",
		query: (p: { userIds: readonly number[] }) => ({ userIds: p.userIds.join(",") }),
		parse: (json) =>
			listOf(json, "data", (item) =>
				isRecord(item) && isId(item["userId"]) && typeof item["isVerified"] === "boolean"
					? { userId: item["userId"], isVerified: item["isVerified"] }
					: null,
			),
	}),

	/** At most 50 at once; only friends get an origin and age. */
	insights: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://apis.roblox.com/profile-insights-api/v1/multiProfileInsights",
		body: (p: { userIds: readonly number[]; rankingStrategy: string }) => ({
			userIds: p.userIds.map(String),
			rankingStrategy: p.rankingStrategy,
		}),
		parse: record,
	}),

	/** Some components are left out for viewers the user blocked. */
	components: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://apis.roblox.com/profile-platform-api/v1/profiles/get",
		body: (p: { userId: number; components: readonly string[] }) => ({
			profileId: String(p.userId),
			profileType: "User",
			components: p.components.map((component) => ({ component })),
		}),
		parse: record,
	}),

	/** Names and verification, by Roblox's field names. */
	details: defineEndpoint({
		method: "POST",
		write: false,
		url: () => "https://apis.roblox.com/user-profile-api/v1/user/profiles/get-profiles",
		body: (p: { userIds: readonly number[]; fields: readonly string[] }) => ({
			userIds: p.userIds,
			fields: p.fields,
		}),
		parse: record,
	}),

	/** Your friends who own an item, a page at a time. */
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
		parse: record,
	}),
}
