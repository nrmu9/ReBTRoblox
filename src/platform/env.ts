const manifest = chrome.runtime.getManifest()

export const IS_MANIFEST_V3 = manifest.manifest_version === 3
export const IS_FIREFOX = "browser_specific_settings" in manifest
export const IS_CHROME = !IS_FIREFOX
export const IS_DEV_MODE = manifest.short_name === "ReBTRoblox_DEV"

export const THROW_DEV_WARNING = (message: string): void => {
	console.warn(message)

	if (IS_DEV_MODE) {
		alert(message)
	}
}
