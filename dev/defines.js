"use strict"

// The build-time constants of src/platform/globals.d.ts, shared by the build, the unit tests and test pages.

/**
 * @param {object} options
 * @param {"firefox" | "chrome"} options.target
 * @param {boolean} [options.dev]
 * @param {boolean} [options.background]
 * @param {boolean} [options.passkeyProxy]
 * @returns {Record<string, string>}
 */
const defines = ({ target, dev = false, background = false, passkeyProxy = false }) => {
	if (target !== "firefox" && target !== "chrome") {
		throw new Error(`unknown target ${target}`)
	}

	return {
		"process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production"),
		__DEV__: JSON.stringify(dev),
		__MV3__: JSON.stringify(target === "chrome"),
		IS_MANIFEST_V3: JSON.stringify(target === "chrome"),
		IS_CHROME: JSON.stringify(target === "chrome"),
		IS_FIREFOX: JSON.stringify(target === "firefox"),
		// Dev builds add the stylesheets from script, which reloads them.
		__MANIFEST_CSS__: JSON.stringify(!dev),
		__PASSKEY_PROXY__: JSON.stringify(passkeyProxy),
		__BACKGROUND__: JSON.stringify(background),
	}
}

module.exports = { defines }
