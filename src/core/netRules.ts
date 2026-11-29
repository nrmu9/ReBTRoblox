import { IS_CHROME } from "@/core/env"

// declarativeNetRequest rules, which only the Chrome build uses. Their ids
// live here, so two features never pick the same one and replace each other's.

export const RULE_IDS = {
	/** Answers the page's /?btr_settings request with the settings, at document_start. */
	sharedData: 9001,
	/** Gives our requests to Roblox's join service its client's user agent, while any is running. */
	clientUserAgent: 9010,
} as const

/** What Roblox's join service wants to see: only its client asks it some things. */
export const CLIENT_USER_AGENT = "Roblox/WinInet"

// Updates go out one after another, so a removal and an addition made close
// together can't land in the wrong order.
let updates: Promise<void> = Promise.resolve()

/** Changes the session rules in turn with every other change made here. */
export const updateSessionRules = (options: chrome.declarativeNetRequest.UpdateRuleOptions): Promise<void> =>
	(updates = updates
		.then(() => chrome.declarativeNetRequest.updateSessionRules(options))
		.catch((err: unknown) => console.warn("[btr] could not update the network rules", err)))

// Chrome won't let fetch set a User-Agent, so a rule sets it on the
// extension's own POSTs to gamejoin.roblox.com, and none of the page's. It is
// in place before a request goes out, stays while any runs, and goes a little
// after the last, rather than staying for good. Firefox takes the header from
// fetch itself, which the callers set as well.
const AGENT_LINGER = 5e3
let holders = 0
let agentSet = false
let agentRemoval: ReturnType<typeof setTimeout> | undefined

const holdClientAgent = async () => {
	holders++
	clearTimeout(agentRemoval)

	if (!agentSet) {
		agentSet = true
		await updateSessionRules({
			removeRuleIds: [RULE_IDS.clientUserAgent],
			addRules: [
				{
					id: RULE_IDS.clientUserAgent,
					action: {
						type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
						requestHeaders: [
							{
								header: "User-Agent",
								operation: chrome.declarativeNetRequest.HeaderOperation.SET,
								value: CLIENT_USER_AGENT,
							},
						],
					},
					condition: {
						requestMethods: [chrome.declarativeNetRequest.RequestMethod.POST],
						requestDomains: ["gamejoin.roblox.com"],
						initiatorDomains: [chrome.runtime.id],
					},
				},
			],
		})
	}
}

const releaseClientAgent = () => {
	if (--holders > 0) {
		return
	}

	agentRemoval = setTimeout(() => {
		agentSet = false
		void updateSessionRules({ removeRuleIds: [RULE_IDS.clientUserAgent] })
	}, AGENT_LINGER)
}

/** Background only: runs `request` with the extension's gamejoin POSTs sent as Roblox's client. */
export const asRobloxClient = async <T>(request: () => Promise<T>): Promise<T> => {
	if (!IS_CHROME) {
		return request()
	}

	await holdClientAgent()

	try {
		return await request()
	} finally {
		releaseClientAgent()
	}
}

/** Background only: a rule left from a worker that stopped while one was in place. */
export const clearClientAgent = (): void => {
	if (IS_CHROME) {
		void updateSessionRules({ removeRuleIds: [RULE_IDS.clientUserAgent] })
	}
}
