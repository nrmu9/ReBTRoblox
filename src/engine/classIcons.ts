import { ApiDump } from "@/engine/ApiDump"
import { loadStudioFile } from "@/engine/ClientContent"

// Studio's current Explorer icons, read from its own installer package a file at a time.

const PACKAGE = "content-studio_svg_textures.zip"
const FOLDER = "shared/insertableobjects"
/** Studio's icon for anything it has none for. */
const GENERIC = "Class"

/** Classes Studio shows with another's icon. */
const SHARED: ReadonlyArray<[RegExp, string]> = [
	[/^(KeyframeSequence|Keyframe|KeyframeMarker|Pose|NumberPose|CurveAnimation)$/, "Animation"],
	[/Value$/, "Value"],
	[/Service$/, "Service"],
]

/** A loaded icon's url; null when Studio's package can't be reached, so the old icons stay. */
const icons = new Map<string, string | null>()
const loading = new Set<string>()

const toDataUrl = (buffer: ArrayBuffer) => {
	const bytes = new Uint8Array(buffer)
	let text = ""

	for (let i = 0; i < bytes.length; i += 0x8000) {
		text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
	}

	return `data:image/png;base64,${btoa(text)}`
}

/** The icon names to try for a class, in order. */
export const iconCandidates = (className: string): string[] => [
	className,
	...SHARED.filter(([test]) => test.test(className)).map(([, name]) => name),
	...ApiDump.getSuperclasses(className),
	GENERIC,
]

const load = async (key: string, className: string, dark: boolean) => {
	let found: ArrayBuffer | null = null

	for (const name of iconCandidates(className)) {
		const path = `${FOLDER}/${dark ? "dark" : "light"}/standard/${name.toLowerCase()}@2x.png`
		found = await loadStudioFile(PACKAGE, path).catch(() => null)

		if (found) {
			break
		}
	}

	icons.set(key, found ? toDataUrl(found) : null)
	loading.delete(key)
}

/** Whether Roblox's dark theme is on, on the site or the Creator Hub. */
export const isDarkTheme = (): boolean =>
	!!document.body?.classList.contains("dark-theme") ||
	document.documentElement.classList.contains("color-mode-dark")

/**
 * Studio's icon for a class: its url, null if there's none to be had, or undefined while it loads.
 * Asking again after it loads gives the url.
 */
export const classIcon = (className: string, dark: boolean): string | null | undefined => {
	const key = `${dark ? "dark" : "light"}/${className}`

	if (icons.has(key)) {
		return icons.get(key)
	}

	if (!loading.has(key)) {
		loading.add(key)
		void load(key, className, dark)
	}

	return undefined
}
