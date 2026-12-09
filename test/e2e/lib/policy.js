// @ts-check
"use strict"

// What each request is allowed to do. Reads are recorded and replayed, writes never leave the browser.

const ROBLOX_HOST = /(^|\.)(roblox\.com|rbxcdn\.com)$/

// POSTs that only read, as Roblox's batch lookups do. They are sent when recording and replayed after.
const READ_POSTS = [
	/^https:\/\/thumbnails\.roblox\.com\/v1\/batch$/,
	/^https:\/\/presence\.roblox\.com\/v1\/presence\/users$/,
	/^https:\/\/users\.roblox\.com\/v1\/(users|usernames\/users)$/,
	/^https:\/\/catalog\.roblox\.com\/v1\/catalog\/items\/details$/,
	/^https:\/\/catalog\.roblox\.com\/v2\/search\/items\/details$/,
	/^https:\/\/apis\.roblox\.com\/discovery-api\/omni-recommendation(-metadata)?$/,
	/^https:\/\/apis\.roblox\.com\/user-profile-api\/v1\/user\/profiles\/get-profiles$/,
	/^https:\/\/apis\.roblox\.com\/profile-platform-api\/v1\/profiles\/get$/,
	/^https:\/\/apis\.roblox\.com\/look-api\/v1\/looks\/search$/,
	/^https:\/\/apis\.roblox\.com\/marketplace-items\/v1\/items\/details$/,
	/^https:\/\/apis\.roblox\.com\/marketplace-sales\/v1\/item\/[^/]+\/resellers$/,
	/^https:\/\/apis\.roblox\.com\/experience-guidelines-api\/experience-guidelines\/get-age-recommendation$/,
	/^https:\/\/apis\.roblox\.com\/experience-guidelines-service\/v2beta1\/batch-rating-display$/,
	/^https:\/\/apis\.roblox\.com\/universal-app-configuration\/v1\/behaviors\/[^/]+\/content$/,
	/^https:\/\/apis\.roblox\.com\/product-experimentation-platform\/v1\/projects\/\d+\/values$/,
	/^https:\/\/apis\.roblox\.com\/guac-v2\/v1\/bundles\/[^/]+$/,
	/^https:\/\/apis\.roblox\.com\/game-passes\/v1\/game-passes\/batch$/,
	/^https:\/\/apis\.roblox\.com\/showcases-api\/v1\/users\/profile\/playerassets-json$/,
	/^https:\/\/apis\.roblox\.com\/search-api\/omni-search$/,
	/^https:\/\/apis\.roblox\.com\/platform-chat-api\/v1\/get-conversations$/,
	/^https:\/\/apis\.roblox\.com\/credit-balance\/v1\/get-conversion-metadata$/,
	/^https:\/\/games\.roblox\.com\/v1\/games\/multiget-place-details$/,
	/^https:\/\/groups\.roblox\.com\/v1\/groups\/policies$/,
	/^https:\/\/friends\.roblox\.com\/v1\/users\/\d+\/friends\/statuses$/,
	/^https:\/\/friends\.roblox\.com\/v1\/user\/following-exists$/,
	/^https:\/\/apis\.roblox\.com\/profile-insights-api\/v1\/multiProfileInsights$/,
	/^https:\/\/apis\.roblox\.com\/social-proof-api\/v1\/social-proof\/entity\/connections$/,
	/^https:\/\/apis\.roblox\.com\/platform-chat-api\/v1\/get-chat-moderation-statuses$/,
	/^https:\/\/develop\.roblox\.com\/v1\/assets\/latest-versions$/,
	/^https:\/\/apis\.roblox\.com\/user-blocking-api\/v1\/users\/batch-check-reciprocal-block$/,
	/^https:\/\/assetdelivery\.roblox\.com\/v[12]\/assets\/batch$/,
	/^https:\/\/apis\.roblox\.com\/toolbox-service\/v2\/assets:search$/,
	/^https:\/\/apis\.roblox\.com\/analytics-query-gateway\/v1\/metrics\/resource\/RESOURCE_TYPE_[A-Z]+\/id\/\d+$/,
	/^https:\/\/apis\.roblox\.com\/content-licensing-api\/v1\/recommendations\/license-recommendations$/,
	/^https:\/\/apis\.roblox\.com\/asset-permissions-api\/v1\/assets\/check-permissions$/,
	// Draws an avatar wearing something, as Try On does. The avatar itself is not changed.
	/^https:\/\/avatar\.roblox\.com\/v1\/avatar\/render$/,
	/^https:\/\/premiumfeatures\.roblox\.com\/v1\/users\/\d+\/validate-membership$/,
]

// Telemetry and heartbeats: answered with an empty success and never sent, in every mode.
const SINKS = [
	/^https:\/\/ecsv2\.roblox\.com\//,
	/^https:\/\/metrics\.roblox\.com\//,
	/^https:\/\/ephemeralcounters\.api\.roblox\.com\//,
	/^https:\/\/apis\.roblox\.com\/(user-heartbeats-api|rotating-client-service|otel-collector|client-telemetry|pe|product-experimentation-platform\/v1\/exposure)/,
	/^https:\/\/apis\.roblox\.com\/(experience-signals-ingest|beacon-api|realtime-replay-api)\//,
	/^https:\/\/(lms|tracing)\.roblox\.com\//,
	// Live notifications. Firefox falls back to polling once the replay refuses its socket.
	/^https:\/\/realtime(-signalr)?\.roblox\.com\//,
	/^https:\/\/apis\.roblox\.com\/account-security-service\/v1\/metrics\/record$/,
	// The same beacon, when Roblox builds its address before knowing the API host.
	/^https:\/\/www\.roblox\.com\/.*\/account-security-service\/v1\/metrics\/record$/,
	/^https:\/\/apis\.roblox\.com\/[^?]*\/(log|logs|events|event|telemetry|counters|metrics|exposures?)(\?|$)/,
	/^https:\/\/apis\.roblox\.com\/(roblox-ad-tracking|ad-tracking|ads\/v1\/(impressions|clicks))/,
	/^https:\/\/www\.roblox\.com\/(pe|game\/report-event|my\/timezone|request-error)\b/,
	// Network latency probes, and favicons, which the browser asks for itself.
	/^https:\/\/[^/]+\.roblox\.com\/_\/_\/1px\.gif/,
	/^https:\/\/[^?]+\.ico(\?|$)/,
	/^https:\/\/(www\.)?google-analytics\.com\//,
	/^https:\/\/[^/]*\.(googletagmanager|doubleclick|google)\.com\//,
]

/** @type {typeof import("./policy").isRoblox} */
const isRoblox = (url) => {
	try {
		return ROBLOX_HOST.test(new URL(url).hostname)
	} catch {
		return false
	}
}

/** @param {string} url */
const isHttp = (url) => url.startsWith("https://") || url.startsWith("http://")
/** @param {string} url */
const isLoopback = (url) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(url)
/** @param {string} method */
const isRead = (method) => method === "GET" || method === "HEAD"

/**
 * One of: pass (not ours to handle), preflight, read, sink, write.
 * Writes are only sent as a fake the test set up. Otherwise they are blocked.
 * @type {typeof import("./policy").classify}
 */
const classify = (method, url) => {
	if (!isHttp(url) || isLoopback(url)) {
		return "pass"
	}

	if (method === "OPTIONS") {
		return "preflight"
	}

	if (SINKS.some((re) => re.test(url))) {
		return "sink"
	}

	if (isRead(method)) {
		return "read"
	}

	const bare = url.split("?")[0] ?? url

	if (READ_POSTS.some((re) => re.test(bare))) {
		return "read"
	}

	// A write elsewhere can't touch the account, but nothing outside Roblox needs one either.
	return isRoblox(url) ? "write" : "sink"
}

// Query parameters that change on every load (cache busters, session ids), left out of a request's key.
const VOLATILE = new Set([
	"_",
	"t",
	"ts",
	"timestamp",
	"time",
	"cb",
	"cachebuster",
	"cachebust",
	"nocache",
	"rand",
	"random",
	"nonce",
	"sessionid",
	"session_id",
	"requestid",
	"pagesessionid",
	"discoverypagesessionid",
	"homepagesessionid",
	"searchsessionid",
	"correlationid",
	"_ga",
])

/** @type {typeof import("./policy").normalizeUrl} */
const normalizeUrl = (url) => {
	const parsed = new URL(url)
	parsed.hash = ""

	const params = [...parsed.searchParams].filter(([name]) => !VOLATILE.has(name.toLowerCase()))
	params.sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv))
	parsed.search = new URLSearchParams(params).toString()

	return parsed.toString()
}

/** @type {typeof import("./policy").bareUrl} */
const bareUrl = (url) => {
	const parsed = new URL(url)
	return `${parsed.origin}${parsed.pathname}`
}

/** @type {typeof import("./policy").matchesRule} */
const matchesRule = (rule, method, url) => {
	if (rule.method && rule.method.toUpperCase() !== method) {
		return false
	}

	const { match } = rule
	return typeof match === "string"
		? url.includes(match)
		: match instanceof RegExp
			? match.test(url)
			: match(url, method)
}

module.exports = { classify, isRoblox, normalizeUrl, bareUrl, matchesRule }
