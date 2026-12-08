import { AssetType } from "@/api/enums"
import { bufferToString } from "@/util"

// Plain number lists, so any assetTypeId can be looked up.
type AssetTypeIds = readonly number[]

export const InvalidExplorableAssetTypeIds: AssetTypeIds = [
	AssetType.Image,
	AssetType.Audio,
	AssetType.Mesh,
	AssetType.Lua,
	AssetType.HTML,
	AssetType.Text,
	AssetType.Avatar,
	AssetType.Badge,
	AssetType.GroupEmblem,
	AssetType.Package,
	AssetType.YouTubeVideo,
	AssetType.GamePass,
	AssetType.App,
	AssetType.Code,
	AssetType.TexturePack,
]
export const InvalidDownloadableAssetTypeIds: AssetTypeIds = [
	AssetType.Badge,
	AssetType.Package,
	AssetType.GamePass,
]

export const LayeredClothingAssetTypeIds: AssetTypeIds = [
	AssetType.TShirtAccessory,
	AssetType.ShirtAccessory,
	AssetType.PantsAccessory,
	AssetType.JacketAccessory,
	AssetType.SweaterAccessory,
	AssetType.ShortsAccessory,
	AssetType.LeftShoeAccessory,
	AssetType.RightShoeAccessory,
	AssetType.DressSkirtAccessory,
]
export const AccessoryAssetTypeIds: AssetTypeIds = [
	AssetType.Hat,
	AssetType.HairAccessory,
	AssetType.FaceAccessory,
	AssetType.NeckAccessory,
	AssetType.ShoulderAccessory,
	AssetType.FrontAccessory,
	AssetType.BackAccessory,
	AssetType.WaistAccessory,
	AssetType.EarAccessory,
	AssetType.EyeAccessory,
	...LayeredClothingAssetTypeIds,
	AssetType.EyebrowAccessory,
	AssetType.EyelashAccessory,
]
export const WearableAssetTypeIds: AssetTypeIds = [
	AssetType.TShirt,
	AssetType.Shirt,
	AssetType.Pants,
	AssetType.Head,
	AssetType.Face,
	AssetType.Gear,
	AssetType.Torso,
	AssetType.RightArm,
	AssetType.LeftArm,
	AssetType.LeftLeg,
	AssetType.RightLeg,
	...AccessoryAssetTypeIds,
	AssetType.DynamicHead,
]
export const AnimationPreviewAssetTypeIds: AssetTypeIds = [
	AssetType.Animation,
	AssetType.ClimbAnimation,
	AssetType.DeathAnimation,
	AssetType.FallAnimation,
	AssetType.IdleAnimation,
	AssetType.JumpAnimation,
	AssetType.RunAnimation,
	AssetType.SwimAnimation,
	AssetType.WalkAnimation,
	AssetType.PoseAnimation,
	AssetType.EmoteAnimation,
]

export function getAssetFileType(assetTypeId: number, input: ArrayBuffer | Uint8Array) {
	const buffer = input instanceof ArrayBuffer ? new Uint8Array(input) : input

	switch (assetTypeId) {
		case AssetType.Image:
			if (buffer) {
				switch (buffer[0]) {
					case 0xff:
						return "jpg"
					case 0x89:
					default:
						return "png"
					case 0x4d:
						return "tif"
					case 0x49:
						return "tif"
					case 0x47:
						return "gif"
					case 0x42:
						return "bmp"
				}
			}

			return "png"
		case AssetType.Audio:
			if (buffer) {
				const header = bufferToString(buffer.subarray(0, 4))
				switch (header) {
					case "RIFF":
						return "wav"
					case "OggS":
						return "ogg"
					default:
						return "mp3"
				}
			}

			return "mp3"
		case AssetType.Mesh:
			return "mesh"
		case AssetType.TexturePack:
			return "xml"
		case AssetType.Place:
			return (buffer && buffer[7] !== 0x21 && "rbxlx") || "rbxl"
		default:
			return (buffer && buffer[7] !== 0x21 && "rbxmx") || "rbxm"
	}
}
