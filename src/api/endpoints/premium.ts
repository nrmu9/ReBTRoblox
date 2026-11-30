import { asRecord, bool } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"

const PREMIUM = "https://premiumfeatures.roblox.com/v1"

export const premium = {
	/** Whether someone has Premium. */
	isMember: defineEndpoint({
		url: (p: { userId: number }) => `${PREMIUM}/users/${p.userId}/validate-membership`,
		parse: bool,
	}),

	/** Roblox's Robux and Premium packages with their prices. */
	products: defineEndpoint({
		url: () => `${PREMIUM}/products`,
		query: () => ({ skipPremiumUserCheck: true }),
		parse: asRecord,
	}),
}
