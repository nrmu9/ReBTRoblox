import { createBroker, type Opener, type Popup } from "@/features/creatorHubPasskeys/broker"
import { FRAME_PORT, POPUP_PORT, SHOWING_QUERY } from "@/features/creatorHubPasskeys/protocol"
import { SETTINGS } from "@/platform/settings"

const POPUP_WIDTH = 440
const POPUP_HEIGHT = 300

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

/** Centred on the Creator Hub's window, where there is one. */
const placement = (opener: Opener) =>
	new Promise<{ left?: number; top?: number }>((resolve) => {
		if (opener.windowId === undefined) {
			resolve({})
			return
		}

		chrome.windows.get(opener.windowId, (win) => {
			if (chrome.runtime.lastError || win?.left === undefined || win.top === undefined) {
				resolve({})
				return
			}

			resolve({
				left: Math.max(0, Math.round(win.left + ((win.width ?? POPUP_WIDTH) - POPUP_WIDTH) / 2)),
				top: Math.max(0, Math.round(win.top + ((win.height ?? POPUP_HEIGHT) - POPUP_HEIGHT) / 3)),
			})
		})
	})

const openPopup = async (url: string, opener: Opener): Promise<Popup | null> => {
	const position = await placement(opener)

	return new Promise((resolve) =>
		chrome.windows.create(
			{
				url,
				type: "popup",
				width: POPUP_WIDTH,
				height: POPUP_HEIGHT,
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

/** Firefox, and Chrome dev builds made with --passkey-proxy: see ./protocol.ts. */
export const startPasskeyBroker = (): void => {
	const broker = createBroker({
		isOn,
		isFrameShowing,
		openPopup,
		closePopup: (windowId) => chrome.windows.remove(windowId, () => void chrome.runtime.lastError),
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
