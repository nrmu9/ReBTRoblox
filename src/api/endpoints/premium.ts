import { bool, list, num, opt, shape, str } from "@/api/check"
import { defineEndpoint } from "@/api/endpoint"
import type { UserId } from "@/api/ids"

const PREMIUM = "https://premiumfeatures.roblox.com/v1"

const readProduct = shape({
	robuxAmount: opt(num),
	premiumFeatureTypeName: opt(str),
	price: opt(shape({ amount: opt(num), currency: opt(shape({ currencyCode: opt(str) })) })),
})

export const premium = {
	isMember: defineEndpoint({
		url: (p: { userId: UserId }) => `${PREMIUM}/users/${p.userId}/validate-membership`,
		parse: bool,
	}),

	/** Roblox's Robux and Premium packages with their prices. */
	products: defineEndpoint({
		url: () => `${PREMIUM}/products`,
		query: () => ({ skipPremiumUserCheck: true }),
		parse: shape({ products: list(readProduct) }),
	}),
}
