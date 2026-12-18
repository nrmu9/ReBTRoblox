import { isSuccess } from "@/api/http"
import { answerOf, answerWith, type Answer } from "@/pageWorld/answerXhr"
import type { InjectedTable } from "@/pageWorld/functions"
import { hijackFunction, hijackXHR, reused } from "@/pageWorld/hooks"
import { SECOND } from "@/util/time"

const BALANCE = /^https:\/\/economy\.roblox\.com\/v1\/users\/\d+\/currency$/i
const ANSWERS = ["response", "responseText"]
const SPENDS = /purchas|order|economy/i
const SHARE_MS = 10 * SECOND
/** How long the others wait for the first answer before they ask too. */
const WAIT_MS = 3 * SECOND

export const balanceRequestsFunctions = {
	/** Roblox's item page asks for the balance 4 times as it loads, out of 30 a minute. The first answer serves them all. */
	shareBalance: () => {
		const opened = new WeakMap<XMLHttpRequest, string>()
		let first: { url: string; at: number; answer: Promise<Answer | null> } | null = null
		let changed = false

		const stop = () => {
			changed = true
		}

		// Sent when the balance is known to have changed.
		window.addEventListener("navigation-update-user-currency", stop, { once: true })

		hijackXHR((request) => {
			if (String(request.method).toUpperCase() !== "GET" && SPENDS.test(request.url)) {
				stop()
			}
		})

		hijackFunction(XMLHttpRequest.prototype, "open", (target, xhr, args) => {
			if (xhr instanceof XMLHttpRequest) {
				const [method, url, async] = args
				reused.delete(xhr)

				if (String(method).toUpperCase() === "GET" && async !== false && BALANCE.test(String(url))) {
					opened.set(xhr, String(url))
				} else {
					opened.delete(xhr)
				}
			}

			return target.apply(xhr, args)
		})

		hijackFunction(XMLHttpRequest.prototype, "send", (target, xhr, args) => {
			const url = xhr instanceof XMLHttpRequest ? opened.get(xhr) : undefined

			// One with its own response is another extension's to answer.
			if (
				changed ||
				!url ||
				!(xhr instanceof XMLHttpRequest) ||
				ANSWERS.some((prop) => Object.hasOwn(xhr, prop))
			) {
				return target.apply(xhr, args)
			}

			if (first?.url === url && Date.now() - first.at < SHARE_MS) {
				void first.answer.then((answer) => {
					if (answer) {
						reused.add(xhr)
						answerWith(xhr, url, answer)
					} else {
						target.apply(xhr, args)
					}
				})
				return undefined
			}

			first = {
				url,
				at: Date.now(),
				answer: new Promise((resolve) => {
					setTimeout(() => resolve(null), WAIT_MS)
					xhr.addEventListener(
						"loadend",
						() => resolve(isSuccess(xhr.status) ? answerOf(xhr) : null),
						{ once: true },
					)
				}),
			}

			return target.apply(xhr, args)
		})
	},
} satisfies InjectedTable
