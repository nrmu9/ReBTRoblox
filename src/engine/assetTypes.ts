import { bufferToString } from "@/util"

export const InvalidExplorableAssetTypeIds = [1, 3, 4, 5, 6, 7, 16, 21, 22, 32, 33, 34, 35, 37, 63]
export const InvalidDownloadableAssetTypeIds = [21, 32, 34]

export const WearableAssetTypeIds = [
	2, 8, 11, 12, 17, 18, 19, 27, 28, 29, 30, 31, 41, 42, 43, 44, 45, 46, 47, 57, 58, 64, 65, 66, 67, 68, 69,
	70, 71, 72, 76, 77, 79,
]
export const AnimationPreviewAssetTypeIds = [24, 48, 49, 50, 51, 52, 53, 54, 55, 56, 61]
export const AccessoryAssetTypeIds = [
	8, 41, 42, 43, 44, 45, 46, 47, 57, 58, 64, 65, 66, 67, 68, 69, 70, 71, 72, 76, 77,
]
export const LayeredClothingAssetTypeIds = [64, 65, 66, 67, 68, 69, 70, 71, 72]

export function getAssetFileType(assetTypeId: number, input: ArrayBuffer | Uint8Array) {
	const buffer = input instanceof ArrayBuffer ? new Uint8Array(input) : input

	switch (assetTypeId) {
		case 1:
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
		case 3:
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
		case 4:
			return "mesh"
		case 63:
			return "xml"
		case 9:
			return (buffer && buffer[7] !== 0x21 && "rbxlx") || "rbxl"
		default:
			return (buffer && buffer[7] !== 0x21 && "rbxmx") || "rbxm"
	}
}
