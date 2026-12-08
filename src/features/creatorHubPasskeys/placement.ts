/** Outer size for windows.create. Firefox adds its title bar and read-only address bar to the page size. */
export const POPUP_SIZE = { width: 380, height: 290 } as const

export interface Rect {
	readonly left: number
	readonly top: number
	readonly width: number
	readonly height: number
}

interface Size {
	readonly width: number
	readonly height: number
}

/** A window's bounds as windows.get gives them, any of which can be missing. */
type Bounds = { readonly [K in keyof Rect]?: number | undefined }

const isRect = (bounds: Bounds | null | undefined): bounds is Rect =>
	!!bounds &&
	[bounds.left, bounds.top, bounds.width, bounds.height].every((value) => Number.isFinite(value)) &&
	(bounds.width ?? 0) > 0 &&
	(bounds.height ?? 0) > 0

const contains = (area: Rect, x: number, y: number) =>
	x >= area.left && x < area.left + area.width && y >= area.top && y < area.top + area.height

/** The near edge wins when the popup is bigger than the area. */
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))

/**
 * Centred on the Creator Hub's window a little above the middle, where Roblox's 2-step dialog is.
 * Kept inside the screen's work area when the window is on it, otherwise inside the window itself.
 * The background only knows the primary screen.
 */
export const popupPosition = (
	size: Size,
	opener: Bounds | null | undefined,
	screen?: Bounds | null,
): { left: number; top: number } | null => {
	if (!isRect(opener)) {
		return null
	}

	const centreX = opener.left + opener.width / 2
	const centreY = opener.top + opener.height / 2
	const area = isRect(screen) && contains(screen, centreX, centreY) ? screen : opener

	return {
		left: Math.round(clamp(centreX - size.width / 2, area.left, area.left + area.width - size.width)),
		top: Math.round(
			clamp(
				opener.top + (opener.height - size.height) * 0.4,
				area.top,
				area.top + area.height - size.height,
			),
		),
	}
}
