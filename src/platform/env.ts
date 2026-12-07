const manifest = chrome.runtime.getManifest()

// IS_CHROME, IS_FIREFOX and IS_MANIFEST_V3 are build-time globals (src/platform/globals.d.ts).
export const IS_DEV_MODE = manifest.short_name === "ReBTRoblox_DEV"
