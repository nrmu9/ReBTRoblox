import { IS_CHROME } from "@/platform/env"

// Chrome only. All ids live here, so two features never replace each other's rule.
// Plain strings, not the API's enums: AMO's checker warns on those, as Firefox lacks them.

export const RULE_IDS = {
	/** Answers the page's /?btr_settings request with the settings, at document_start. */
	sharedData: 9001,
	clientUserAgent: 9010,
} as const

/** The join service only answers some things for Roblox's client. */
export const CLIENT_USER_AGENT = "Roblox/WinInet"

// Serialized, so a removal and an addition made close together can't land out of order.
let updates: Promise<void> = Promise.resolve()

export const updateSessionRules = (options: chrome.declarativeNetRequest.UpdateRuleOptions): Promise<void> =>
	(updates = updates
		.then(() => chrome.declarativeNetRequest.updateSessionRules(options))
		.catch((err: unknown) => console.warn("[btr] could not update the network rules", err)))

// Chrome won't let fetch set User-Agent; Firefox takes it from fetch, which callers also set.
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
						type: "modifyHeaders" as chrome.declarativeNetRequest.RuleActionType,
						requestHeaders: [
							{
								header: "User-Agent",
								operation: "set" as chrome.declarativeNetRequest.HeaderOperation,
								value: CLIENT_USER_AGENT,
							},
						],
					},
					condition: {
						requestMethods: ["post" as chrome.declarativeNetRequest.RequestMethod],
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

/** Background only. */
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

/** Background only: clears a rule left by a worker that stopped while it was set. */
export const clearClientAgent = (): void => {
	if (IS_CHROME) {
		void updateSessionRules({ removeRuleIds: [RULE_IDS.clientUserAgent] })
	}
}
