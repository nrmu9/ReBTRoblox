import { AssetType } from "@/api/enums"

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
	[AssetType.Hat]: { group: "accessories", label: "Hats" },
	[AssetType.HairAccessory]: { group: "accessories", label: "Hair" },
	[AssetType.FaceAccessory]: { group: "accessories", label: "Face accessories" },
	[AssetType.NeckAccessory]: { group: "accessories", label: "Neck" },
	[AssetType.ShoulderAccessory]: { group: "accessories", label: "Shoulder" },
	[AssetType.FrontAccessory]: { group: "accessories", label: "Front" },
	[AssetType.BackAccessory]: { group: "accessories", label: "Back" },
	[AssetType.WaistAccessory]: { group: "accessories", label: "Waist" },
	[AssetType.EarAccessory]: { group: "accessories", label: "Ears" },
	[AssetType.EyeAccessory]: { group: "accessories", label: "Eyes" },
	[AssetType.Gear]: { group: "accessories", label: "Gear" },

	[AssetType.TShirt]: { group: "clothing", label: "Classic T-shirts" },
	[AssetType.Shirt]: { group: "clothing", label: "Classic shirts" },
	[AssetType.Pants]: { group: "clothing", label: "Classic pants" },
	[AssetType.TShirtAccessory]: { group: "clothing", label: "T-shirts" },
	[AssetType.ShirtAccessory]: { group: "clothing", label: "Shirts" },
	[AssetType.PantsAccessory]: { group: "clothing", label: "Pants" },
	[AssetType.JacketAccessory]: { group: "clothing", label: "Jackets" },
	[AssetType.SweaterAccessory]: { group: "clothing", label: "Sweaters" },
	[AssetType.ShortsAccessory]: { group: "clothing", label: "Shorts" },
	[AssetType.LeftShoeAccessory]: { group: "clothing", label: "Left shoes" },
	[AssetType.RightShoeAccessory]: { group: "clothing", label: "Right shoes" },
	[AssetType.DressSkirtAccessory]: { group: "clothing", label: "Dresses and skirts" },

	[AssetType.Head]: { group: "body", label: "Classic heads" },
	[AssetType.DynamicHead]: { group: "body", label: "Heads" },
	[AssetType.Face]: { group: "body", label: "Classic faces" },
	[AssetType.MoodAnimation]: { group: "body", label: "Moods" },
	[AssetType.Torso]: { group: "body", label: "Torsos" },
	[AssetType.RightArm]: { group: "body", label: "Right arms" },
	[AssetType.LeftArm]: { group: "body", label: "Left arms" },
	[AssetType.LeftLeg]: { group: "body", label: "Left legs" },
	[AssetType.RightLeg]: { group: "body", label: "Right legs" },
	[AssetType.EyebrowAccessory]: { group: "body", label: "Eyebrows" },
	[AssetType.EyelashAccessory]: { group: "body", label: "Eyelashes" },
	[AssetType.FaceMakeup]: { group: "body", label: "Face makeup" },
	[AssetType.LipMakeup]: { group: "body", label: "Lip makeup" },
	[AssetType.EyeMakeup]: { group: "body", label: "Eye makeup" },

	[AssetType.ClimbAnimation]: { group: "animations", label: "Climb" },
	[AssetType.FallAnimation]: { group: "animations", label: "Fall" },
	[AssetType.IdleAnimation]: { group: "animations", label: "Idle" },
	[AssetType.JumpAnimation]: { group: "animations", label: "Jump" },
	[AssetType.RunAnimation]: { group: "animations", label: "Run" },
	[AssetType.SwimAnimation]: { group: "animations", label: "Swim" },
	[AssetType.WalkAnimation]: { group: "animations", label: "Walk" },

	[AssetType.EmoteAnimation]: { group: "emotes", label: "Emotes" },

	[AssetType.AvatarBackground]: { group: "other", label: "Backgrounds" },
}

export const groupOfType = (assetTypeId: number): ItemGroup => ASSET_TYPES[assetTypeId]?.group ?? "other"

// Bundle types from catalog bundle details.
export const groupOfBundle = (bundleType: string): ItemGroup =>
	bundleType === "AnimationPack" ? "animations" : bundleType === "Shoes" ? "clothing" : "body"
