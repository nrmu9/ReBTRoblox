// Windows has no emoji flags, so the countries in serverDetails.ts get small drawn ones.

/** A filled path, or a stroked one when it has a width. */
export type FlagPart = readonly [paint: string, d: string, strokeWidth?: number]

export const FLAG_VIEWBOX = "0 0 30 20"

const W = 30
const H = 20

const RED = "#c8102e"
const WHITE = "#fff"
const BLUE = "#012169"
const GREEN = "#007a3d"
const YELLOW = "#fcd116"

const round = (value: number) => Math.round(value * 100) / 100

const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`

const dot = (cx: number, cy: number, r: number) =>
	`M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`

const star = (cx: number, cy: number, r: number) => {
	const points: string[] = []

	for (let index = 0; index < 10; index++) {
		const radius = index % 2 ? r * 0.4 : r
		const angle = (Math.PI / 5) * index - Math.PI / 2
		points.push(`${round(cx + radius * Math.cos(angle))} ${round(cy + radius * Math.sin(angle))}`)
	}

	return `M${points.join("L")}z`
}

const fill = (paint: string): FlagPart => [paint, rect(0, 0, W, H)]

const stripes = (vertical: boolean, colors: string[]): FlagPart[] =>
	colors.map((paint, index) => {
		const size = (vertical ? W : H) / colors.length
		return [paint, vertical ? rect(index * size, 0, size, H) : rect(0, index * size, W, size)]
	})

const across = (...colors: string[]) => stripes(false, colors)
const down = (...colors: string[]) => stripes(true, colors)

const alternating = (count: number, first: string, second: string) =>
	across(...Array.from({ length: count }, (_, index) => (index % 2 ? second : first)))

const nordic = (field: string, cross: string, width: number): FlagPart[] => [
	fill(field),
	[cross, `M11 0v${H}M0 10h${W}`, width],
]

const unionJack = (w: number, h: number): FlagPart[] => [
	[BLUE, rect(0, 0, w, h)],
	[WHITE, `M0 0L${w} ${h}M${w} 0L0 ${h}`, round(h * 0.2)],
	[RED, `M0 0L${w} ${h}M${w} 0L0 ${h}`, round(h * 0.07)],
	[WHITE, `M${w / 2} 0v${h}M0 ${h / 2}h${w}`, round(h / 3)],
	[RED, `M${w / 2} 0v${h}M0 ${h / 2}h${w}`, round(h * 0.2)],
]

/** The jack's strokes spill past its corner, so the field is drawn again over the spill. */
const southernCross = (starPaint: string): FlagPart[] => [
	...unionJack(15, 10),
	[BLUE, rect(15, 0, 15, 20) + rect(0, 10, 15, 10)],
	[WHITE, star(7.5, 15, 2.6)],
	[starPaint, star(22.5, 15.5, 1.3) + star(22.5, 4.5, 1.3) + star(19, 9, 1.3) + star(25.5, 8, 1.3)],
]

const FLAGS: Record<string, () => FlagPart[]> = {
	AE: () => [...across("#00732f", WHITE, "#000"), ["#ff0000", rect(0, 0, 7.5, H)]],
	AR: () => [...across("#74acdf", WHITE, "#74acdf"), ["#f6b40e", dot(15, 10, 2)]],
	AU: () => southernCross(WHITE),
	BH: () => [fill("#ce1126"), [WHITE, "M0 0h8l4 2-4 2 4 2-4 2 4 2-4 2 4 2-4 2 4 2-4 2H0z"]],
	BR: () => [fill("#009c3b"), ["#ffdf00", "M15 2.5L27 10 15 17.5 3 10z"], ["#002776", dot(15, 10, 4.2)]],
	CA: () => [
		fill(WHITE),
		["#d52b1e", rect(0, 0, 7.5, H) + rect(22.5, 0, 7.5, H)],
		[
			"#d52b1e",
			"M15 4l1.2 2.3 1.6-.6-.5 3.4 2.2-2 .5 1.3 2-.4-.8 2.4 1 .5-3.4 2.6.3 1.2-3.3-.5V18h-.6v-2.8l-3.3.5.3-1.2-3.4-2.6 1-.5-.8-2.4 2 .4.5-1.3 2.2 2-.5-3.4 1.6.6z",
		],
	],
	CH: () => [fill("#da291c"), [WHITE, rect(12.5, 4.5, 5, 11) + rect(9.5, 7.5, 11, 5)]],
	CL: () => [...across(WHITE, "#d52b1e"), ["#0039a6", rect(0, 0, 10, 10)], [WHITE, star(5, 5, 2.6)]],
	CN: () => [
		fill("#de2910"),
		["#ffde00", star(5, 5, 3) + star(10, 2, 1) + star(12, 4, 1) + star(12, 7, 1) + star(10, 9, 1)],
	],
	DE: () => across("#000", "#dd0000", "#ffce00"),
	DK: () => nordic(RED, WHITE, 3),
	ES: () => [fill("#f1bf00"), ["#aa151b", rect(0, 0, W, 5) + rect(0, 15, W, 5)]],
	FI: () => nordic(WHITE, "#002f6c", 5),
	FR: () => down("#0055a4", WHITE, "#ef4135"),
	GB: () => unionJack(W, H),
	HK: () => [fill("#de2910"), [WHITE, star(15, 10, 5.5)]],
	ID: () => across("#ce1126", WHITE),
	IE: () => down("#169b62", WHITE, "#ff883e"),
	IL: () => [
		fill(WHITE),
		["#0038b8", rect(0, 2, W, 2.5) + rect(0, 15.5, W, 2.5)],
		["#0038b8", "M15 6l3.5 6h-7zM15 14l-3.5-6h7z", 0.8],
	],
	IN: () => [...across("#ff9933", WHITE, "#138808"), ["#000080", dot(15, 10, 2.4), 0.7]],
	IT: () => down("#009246", WHITE, "#ce2b37"),
	JP: () => [fill(WHITE), ["#bc002d", dot(15, 10, 6)]],
	KR: () => [
		fill(WHITE),
		["#cd2e3a", dot(15, 10, 5)],
		["#0047a0", "M10 10a5 5 0 0 0 10 0z"],
		["#000", "M4 5.5l3.5-3M22.5 2.5l3.5 3M4 14.5l3.5 3M22.5 17.5l3.5-3", 1.6],
	],
	MX: () => [...down("#006847", WHITE, "#ce1126"), ["#8c6a2b", dot(15, 10, 2.4)]],
	MY: () => [
		...alternating(14, "#cc0001", WHITE),
		["#010066", rect(0, 0, 15, 11.4)],
		[YELLOW, dot(6, 5.7, 3.6) + star(11.2, 5.7, 2.2)],
		["#010066", dot(7.1, 5.7, 3)],
	],
	NG: () => down("#008751", WHITE, "#008751"),
	NL: () => across("#ae1c28", WHITE, "#21468b"),
	NZ: () => southernCross("#c8102e"),
	OM: () => [fill("#db161b"), [WHITE, rect(7.5, 0, 22.5, 6.7)], ["#008000", rect(7.5, 13.3, 22.5, 6.7)]],
	PE: () => down("#d91023", WHITE, "#d91023"),
	PH: () => [...across("#0038a8", "#ce1126"), [WHITE, "M0 0L17 10 0 20z"], [YELLOW, dot(5.5, 10, 2)]],
	PL: () => across(WHITE, "#dc143c"),
	SA: () => [fill("#006c35"), [WHITE, rect(7, 6.5, 16, 1) + rect(7, 8.5, 16, 1) + rect(8, 13, 14, 1.2)]],
	SE: () => nordic("#006aa7", "#fecc00", 3.5),
	SG: () => [
		...across("#ef3340", WHITE),
		[WHITE, dot(6, 5, 3.2)],
		["#ef3340", dot(7.3, 5, 3)],
		[
			WHITE,
			dot(9.5, 3, 0.6) +
				dot(11, 4.3, 0.6) +
				dot(10.4, 6.2, 0.6) +
				dot(8.6, 6.2, 0.6) +
				dot(8, 4.3, 0.6),
		],
	],
	TH: () => across("#a51931", WHITE, "#2d2a4a", "#2d2a4a", WHITE, "#a51931"),
	TW: () => [fill("#fe0000"), ["#000095", rect(0, 0, 15, 10)], [WHITE, dot(7.5, 5, 2.6)]],
	US: () => [...alternating(13, "#b22234", WHITE), ["#3c3b6e", rect(0, 0, 12, 10.8)]],
	ZA: () => [
		...across("#e03c31", "#001489"),
		[WHITE, `M0 0L12 10 0 20M12 10H${W}`, 6.5],
		[GREEN, `M0 0L12 10 0 20M12 10H${W}`, 4],
		["#ffb81c", "M0 3L9.5 10 0 17z"],
		["#000", "M0 5L7 10 0 15z"],
	],
}

/** Null for a country without a drawn flag; show its code instead. */
export const flagParts = (code: string | null | undefined): FlagPart[] | null =>
	(code && Object.hasOwn(FLAGS, code) && FLAGS[code]?.()) || null

export const FLAG_CODES = Object.keys(FLAGS)
