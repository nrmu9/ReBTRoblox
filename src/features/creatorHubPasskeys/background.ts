import { createBroker, type Opener, type Popup } from "@/features/creatorHubPasskeys/broker"
import { POPUP_SIZE, popupPosition, type Rect } from "@/features/creatorHubPasskeys/placement"
import { FRAME_PORT, POPUP_PORT, SHOWING_QUERY } from "@/features/creatorHubPasskeys/protocol"
import { SETTINGS } from "@/platform/settings"
import { getUnknown } from "@/util/unknown"

const isOn = () =>
	new Promise<boolean>((resolve) =>
		SETTINGS.load(() => resolve(SETTINGS.get("create.enabled") && SETTINGS.get("create.fixPasskeys"))),
	)

const isFrameShowing = (tabId: number) =>
	new Promise<boolean>((resolve) =>
		chrome.tabs.sendMessage(tabId, { type: SHOWING_QUERY }, { frameId: 0 }, (answer: unknown) => {
			void chrome.runtime.lastError // no listener there: not showing
			resolve(answer === true)
		}),
	)

/** The primary screen's work area. Firefox's background page has a screen but Chrome's worker doesn't. */
const workArea = (): Rect | null => {
	const screen = "screen" in globalThis ? globalThis.screen : null
	// Non-standard, so the DOM types leave them out.
	const offset = (key: "availLeft" | "availTop") => {
		const value = screen && getUnknown(screen, key)
		return typeof value === "number" ? value : 0
	}

	return screen
		? {
				left: offset("availLeft"),
				top: offset("availTop"),
				width: screen.availWidth,
				height: screen.availHeight,
			}
		: null
}

const placement = (opener: Opener) =>
	new Promise<{ left?: number; top?: number }>((resolve) => {
		if (opener.windowId === undefined) {
			resolve({})
			return
		}

		chrome.windows.get(opener.windowId, (win) => {
			void chrome.runtime.lastError
			resolve(popupPosition(POPUP_SIZE, win, workArea()) ?? {})
		})
	})

const openPopup = async (url: string, opener: Opener): Promise<Popup | null> => {
	const position = await placement(opener)

	return new Promise((resolve) =>
		chrome.windows.create(
			{
				url,
				type: "popup",
				width: POPUP_SIZE.width,
				height: POPUP_SIZE.height,
				focused: true,
				...position,
				...(opener.incognito && { incognito: true }),
			},
			(win) => {
				const tabId = win?.tabs?.[0]?.id

				if (chrome.runtime.lastError || win?.id === undefined || tabId === undefined) {
					resolve(null)
				} else {
					resolve({ windowId: win.id, tabId })
				}
			},
		),
	)
}

/** For Firefox and Chrome dev builds made with --passkey-proxy. See ./protocol.ts. */
export const startPasskeyBroker = (): void => {
	const broker = createBroker({
		isOn,
		isFrameShowing,
		openPopup,
		closePopup: (windowId) => chrome.windows.remove(windowId, () => void chrome.runtime.lastError),
		focusPopup: (windowId) =>
			chrome.windows.update(windowId, { focused: true }, () => void chrome.runtime.lastError),
		after: (ms, run) => {
			const timer = setTimeout(run, ms)
			return () => clearTimeout(timer)
		},
	})

	chrome.runtime.onConnect.addListener((port) => {
		if (port.name === FRAME_PORT) {
			broker.onFramePort(port)
		} else if (port.name === POPUP_PORT) {
			broker.onPopupPort(port)
		}
	})

	chrome.windows.onRemoved.addListener((windowId) => broker.onWindowRemoved(windowId))
}
