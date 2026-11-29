import { isRecord } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const AVATAR = "https://avatar.roblox.com"

const record = (json: unknown) => (isRecord(json) ? json : null)

/** The `model` field, for parseLook to read. */
const field = (key: string) => (json: unknown) =>
	isRecord(json) && key in json ? { model: json[key] } : null

const SELECTION_TYPES = [0, 1, 2, 3, 4, 5]

export const avatar = {
	/** What you wear now, in the editor's own shape. */
	look: defineEndpoint({
		url: () => `${AVATAR}/v4/avatar`,
		query: () => ({ selectionTypes: SELECTION_TYPES }),
		parse: field("avatarModel"),
	}),

	outfitLook: defineEndpoint({
		url: (p: { outfitId: number }) => `${AVATAR}/v4/outfits/${p.outfitId}/details`,
		query: () => ({ checkAssetAvailability: true }),
		parse: field("outfitModel"),
	}),

	/** One part of a look; the editor sends several in a row. */
	update: defineEndpoint({
		method: "PATCH",
		write: true,
		what: "change your avatar",
		url: () => `${AVATAR}/v4/avatar`,
		body: (p: { update: object }) => p.update,
		parse: (json) => ({ json }),
	}),

	setBodyColors: defineEndpoint({
		method: "POST",
		write: true,
		what: "change your avatar's body colors",
		url: () => `${AVATAR}/v2/avatar/set-body-colors`,
		body: (p: { bodyColor3s: Record<string, string> }) => p.bodyColor3s,
		parse: record,
	}),

	/** Renders a look into a thumbnail; changes nothing on the account. */
	render: defineEndpoint({
		method: "POST",
		write: false,
		url: () => `${AVATAR}/v1/avatar/render`,
		body: (p: { request: unknown }) => p.request,
		parse: record,
	}),
}
