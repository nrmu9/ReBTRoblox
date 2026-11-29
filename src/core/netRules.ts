// declarativeNetRequest rules, which only the Chrome build uses. Their ids
// live here, so two features never pick the same one and replace each other's.

export const RULE_IDS = {
	/** Answers the page's /?btr_settings request with the settings, at document_start. */
	sharedData: 9001,
	/** Gives server lookups Roblox's client user agent, while any is running. */
	clientUserAgent: 9010,
} as const

// Updates go out one after another, so a removal and an addition made close
// together can't land in the wrong order.
let updates: Promise<void> = Promise.resolve()

/** Changes the session rules in turn with every other change made here. */
export const updateSessionRules = (options: chrome.declarativeNetRequest.UpdateRuleOptions): Promise<void> =>
	(updates = updates
		.then(() => chrome.declarativeNetRequest.updateSessionRules(options))
		.catch((err: unknown) => console.warn("[btr] could not update the network rules", err)))
