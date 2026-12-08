/** Roblox's default shirt and pants lists, from avatar-rules, and how different legs must be from the torso. */
export interface DefaultClothingRules {
	shirts: readonly number[]
	pants: readonly number[]
	minDifference: number
}

/** The default shirt and pants an avatar is given. Null when nothing is known. */
export interface DefaultClothing {
	shirt: number
	pants: number
	minDifference: number
}

type Lab = [number, number, number]

const D65 = [95.047, 100, 108.883] as const

const linear = (c: number) => (c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92) * 100
const labPart = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116)

/** CIE Lab of a "#RRGGBB" colour, under D65. */
export const hexToLab = (hex: string): Lab => {
	const n = parseInt(hex.replace("#", ""), 16)
	const r = linear(((n >> 16) & 255) / 255)
	const g = linear(((n >> 8) & 255) / 255)
	const b = linear((n & 255) / 255)

	const x = labPart((r * 0.4124 + g * 0.3576 + b * 0.1805) / D65[0])
	const y = labPart((r * 0.2126 + g * 0.7152 + b * 0.0722) / D65[1])
	const z = labPart((r * 0.0193 + g * 0.1192 + b * 0.9505) / D65[2])

	return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

const DEG = Math.PI / 180
const POW25_7 = 25 ** 7

const hueOf = (b: number, a: number) => {
	if (b === 0 && a === 0) {
		return 0
	}

	const h = Math.atan2(b, a) / DEG
	return h < 0 ? h + 360 : h
}

/** The CIEDE2000 colour difference. */
export const deltaE2000 = ([L1, a1, b1]: Lab, [L2, a2, b2]: Lab): number => {
	const meanC = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2
	const G = 0.5 * (1 - Math.sqrt(meanC ** 7 / (meanC ** 7 + POW25_7)))

	const ap1 = (1 + G) * a1
	const ap2 = (1 + G) * a2
	const Cp1 = Math.hypot(ap1, b1)
	const Cp2 = Math.hypot(ap2, b2)
	const hp1 = hueOf(b1, ap1)
	const hp2 = hueOf(b2, ap2)
	const chromatic = Cp1 * Cp2 !== 0

	let dhp = 0
	if (chromatic) {
		dhp = hp2 - hp1
		dhp += dhp > 180 ? -360 : dhp < -180 ? 360 : 0
	}

	const dL = L2 - L1
	const dC = Cp2 - Cp1
	const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dhp / 2) * DEG)

	const meanL = (L1 + L2) / 2
	const meanCp = (Cp1 + Cp2) / 2
	let meanHp = hp1 + hp2

	if (chromatic) {
		meanHp = Math.abs(hp1 - hp2) <= 180 ? meanHp / 2 : (meanHp + (meanHp < 360 ? 360 : -360)) / 2
	}

	const T =
		1 -
		0.17 * Math.cos((meanHp - 30) * DEG) +
		0.24 * Math.cos(2 * meanHp * DEG) +
		0.32 * Math.cos((3 * meanHp + 6) * DEG) -
		0.2 * Math.cos((4 * meanHp - 63) * DEG)

	const SL = 1 + (0.015 * (meanL - 50) ** 2) / Math.sqrt(20 + (meanL - 50) ** 2)
	const SC = 1 + 0.045 * meanCp
	const SH = 1 + 0.015 * meanCp * T
	const RC = 2 * Math.sqrt(meanCp ** 7 / (meanCp ** 7 + POW25_7))
	const RT = -Math.sin(60 * Math.exp(-(((meanHp - 275) / 25) ** 2)) * DEG) * RC

	return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH))
}

/** Roblox's pick for a user: the same place in both lists, by user id. */
export const defaultClothingOf = (rules: DefaultClothingRules, userId: number): DefaultClothing | null => {
	const count = Math.min(rules.shirts.length, rules.pants.length)

	if (!count || !Number.isSafeInteger(userId) || userId <= 0) {
		return null
	}

	const index = userId % count
	return { shirt: rules.shirts[index]!, pants: rules.pants[index]!, minDifference: rules.minDifference }
}

interface Colors {
	torso: string
	leftLeg: string
	rightLeg: string
}

/** Which defaults Roblox puts on. Both go on while neither is worn. Pants go on alone under a shirt if a leg looks like the torso. */
export const neededDefaultClothing = (
	colors: Colors,
	minDifference: number,
	wearingShirt: boolean,
	wearingPants: boolean,
): { shirt: boolean; pants: boolean } => {
	const torso = hexToLab(colors.torso)
	const closest = Math.min(
		deltaE2000(hexToLab(colors.leftLeg), torso),
		deltaE2000(hexToLab(colors.rightLeg), torso),
	)
	const bare = !wearingPants && closest <= minDifference

	return { shirt: bare && !wearingShirt, pants: bare }
}
