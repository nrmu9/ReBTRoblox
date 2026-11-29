export type ItemGroup = "accessories" | "clothing" | "body" | "animations" | "emotes" | "other"

export const GROUP_LABELS: Record<ItemGroup, string> = {
	accessories: "Accessories",
	clothing: "Clothing",
	body: "Body",
	animations: "Animations",
	emotes: "Emotes",
	other: "Other",
}

export const GROUP_ORDER: ItemGroup[] = ["accessories", "clothing", "body", "animations", "emotes", "other"]

interface TypeInfo {
	group: ItemGroup
	label: string
}

// Avatar asset types by id, named the way Roblox's avatar editor names its tabs.
export const ASSET_TYPES: Record<number, TypeInfo> = {
	8: { group: "accessories", label: "Hats" },
	41: { group: "accessories", label: "Hair" },
	42: { group: "accessories", label: "Face accessories" },
	43: { group: "accessories", label: "Neck" },
	44: { group: "accessories", label: "Shoulder" },
	45: { group: "accessories", label: "Front" },
	46: { group: "accessories", label: "Back" },
	47: { group: "accessories", label: "Waist" },
	57: { group: "accessories", label: "Ears" },
	58: { group: "accessories", label: "Eyes" },
	19: { group: "accessories", label: "Gear" },

	2: { group: "clothing", label: "Classic T-shirts" },
	11: { group: "clothing", label: "Classic shirts" },
	12: { group: "clothing", label: "Classic pants" },
	64: { group: "clothing", label: "T-shirts" },
	65: { group: "clothing", label: "Shirts" },
	66: { group: "clothing", label: "Pants" },
	67: { group: "clothing", label: "Jackets" },
	68: { group: "clothing", label: "Sweaters" },
	69: { group: "clothing", label: "Shorts" },
	70: { group: "clothing", label: "Left shoes" },
	71: { group: "clothing", label: "Right shoes" },
	72: { group: "clothing", label: "Dresses and skirts" },

	17: { group: "body", label: "Classic heads" },
	79: { group: "body", label: "Heads" },
	18: { group: "body", label: "Classic faces" },
	78: { group: "body", label: "Moods" },
	27: { group: "body", label: "Torsos" },
	28: { group: "body", label: "Right arms" },
	29: { group: "body", label: "Left arms" },
	30: { group: "body", label: "Left legs" },
	31: { group: "body", label: "Right legs" },
	76: { group: "body", label: "Eyebrows" },
	77: { group: "body", label: "Eyelashes" },
	88: { group: "body", label: "Face makeup" },
	89: { group: "body", label: "Lip makeup" },
	90: { group: "body", label: "Eye makeup" },

	48: { group: "animations", label: "Climb" },
	50: { group: "animations", label: "Fall" },
	51: { group: "animations", label: "Idle" },
	52: { group: "animations", label: "Jump" },
	53: { group: "animations", label: "Run" },
	54: { group: "animations", label: "Swim" },
	55: { group: "animations", label: "Walk" },

	61: { group: "emotes", label: "Emotes" },

	92: { group: "other", label: "Backgrounds" },
}

export const EMOTE_TYPE = 61

export const groupOfType = (assetTypeId: number): ItemGroup => ASSET_TYPES[assetTypeId]?.group ?? "other"

// Bundle types from catalog bundle details.
export const groupOfBundle = (bundleType: string): ItemGroup =>
	bundleType === "AnimationPack" ? "animations" : bundleType === "Shoes" ? "clothing" : "body"
