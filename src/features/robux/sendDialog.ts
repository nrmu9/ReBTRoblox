import { html } from "@/dom/html"
import { formatRobux, parseRobux } from "@/features/robux/amounts"
import { checkBalance, learnBalance } from "@/features/robux/balance"
import {
	allowance,
	hardAllowance,
	amountProblem,
	askParentsToSend,
	limitsText,
	MIN_TRANSFER,
	sendRobuxTransfer,
	type Allowance,
	type SentAmounts,
	type TransferLimits,
	type TransferResult,
} from "@/features/robux/transfer"
import {
	forgetSentAmounts,
	getRecipient,
	getSentAmounts,
	getTransferLimits,
	pagePost,
	type Recipient,
} from "@/features/robux/transferData"
import { button as uiButton } from "@/ui/button"
import { dialog } from "@/ui/dialog"
import { loading } from "@/ui/spinner"
import { iconClass, type IconSize } from "@/ui/types"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import type { UserId } from "@/api/ids"
import { api, orNull } from "@/api"
import { must } from "@/util"

// Only the Send button on the confirm step sends anything.
const QUICK_AMOUNTS = [25, 50, 100, 200]

const robuxIcon = (size: IconSize = "small") =>
	html`<span aria-hidden="true" class="${iconClass("regular-robux", size)} shrink-0"></span>`

const button = (label: string | Node, emphasis: boolean) =>
	uiButton({ label, variant: emphasis ? "emphasis" : "standard", className: "btr-send-robux-action" })

const VERIFIED_BADGE = `data:image/svg+xml,${encodeURIComponent(
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12"><rect x="1.6" y="1.6" width="8.8" height="8.8" rx="0.6" transform="rotate(15 6 6)" fill="#06f"/><path d="M3.7 6.1l1.5 1.5 3.1-3.2" fill="none" stroke="#f7f7f8" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
)}`

const robuxLabel = (before: string, robux: number) => {
	const amount = html`<span class="flex items-center gap-xxsmall"></span>`
	amount.append(robuxIcon(), formatRobux(robux))

	const label = html`<span class="flex items-center gap-xsmall text-no-wrap">${before}</span>`
	label.append(amount)
	return label
}

const personRow = (person: Recipient) => {
	const row = html`<div class="flex flex-row items-center gap-medium btr-send-robux-person">
		<span
			class="foundation-web-avatar relative inline-flex items-center justify-center shrink-0 select-none radius-circle size-1200 bg-shift-200 clip"
			><img class="btr-send-robux-headshot" alt=""
		/></span>
		<div class="flex flex-col min-width-0">
			<span class="inline-flex items-center gap-xsmall min-width-0">
				<span class="text-title-medium content-emphasis text-truncate-end text-no-wrap"
					>${person.displayName}</span
				>
				<img class="btr-send-robux-verified" src="${VERIFIED_BADGE}" alt="Verified" />
			</span>
			<span class="text-body-medium content-default text-truncate-end text-no-wrap"
				>@${person.username}</span
			>
		</div>
	</div>`

	const img = req(row, "img.btr-send-robux-headshot")
	if (person.headshot) {
		img.src = person.headshot
	} else {
		img.remove()
	}

	if (!person.verified) {
		req(row, ".btr-send-robux-verified").remove()
	}

	return row
}

const joinedText = (created: Date | null) =>
	created ? `Joined ${created.toLocaleDateString(undefined, { year: "numeric", month: "long" })}` : null

interface Loaded {
	me: UserId
	person: Recipient
	balance: number
	limits: TransferLimits
	sent: SentAmounts
	allowed: Allowance
	hard: Allowance
}

/** Someone is waiting for this one, so it waits out a rate limit. */
const getBalance = async (me: UserId): Promise<number | null> => {
	const known = await checkBalance(me)

	if (known !== null) {
		return known
	}

	const robux = (await orNull(api.economy.currency({ userId: me })))?.robux ?? null

	if (robux !== null) {
		learnBalance({ userId: me, robux, at: Date.now() })
	}

	return robux
}

const load = async (me: UserId, recipientId: UserId): Promise<Loaded | string> => {
	const [person, balance, limits, sent] = await Promise.all([
		getRecipient(me, recipientId),
		getBalance(me),
		getTransferLimits(),
		getSentAmounts(me),
	])

	if (person === undefined) {
		return "Roblox didn't answer. Try again in a moment."
	}

	if (!person) {
		return "That person can't be found."
	}

	if (balance === null || !limits || !sent) {
		return "Roblox wouldn't say how much you can send right now. Try again in a moment."
	}

	return {
		me,
		person,
		balance,
		limits,
		sent,
		allowed: allowance(limits, sent, balance),
		hard: hardAllowance(limits, balance),
	}
}

export const openSendRobux = (me: UserId, recipientId: UserId): void => {
	let busy = false

	const shown = dialog({
		title: "Send Robux",
		body: [loading()],
		actions: [],
		gap: "large",
		size: "medium",
		className: "btr-send-robux-dialog",
		overlayClass: "btr-send-robux-overlay",
		canClose: () => !busy,
	})

	const { content, heading, body } = shown
	const actions = must(shown.actions, "dialog actions")
	const balanceLabel = html`<span
		class="flex items-center gap-xsmall text-label-medium content-emphasis btr-send-robux-balance"
	></span>`

	const header = html`<div class="flex flex-row items-center justify-between btr-send-robux-header"></div>`
	heading.replaceWith(header)
	heading.classList.add("flex", "items-center", "gap-xsmall")
	heading.prepend(
		html`<span aria-hidden="true" class="${iconClass("regular-roblox-plus", "large")}"></span>`,
	)
	header.append(heading, balanceLabel)
	body.classList.add("btr-send-robux-body")
	actions.classList.add("btr-send-robux-actions")
	actions.hidden = true

	const close = () => void shown.close()

	const show = (parts: Element[], buttons: HTMLButtonElement[]) => {
		body.replaceChildren(...parts)
		actions.replaceChildren(...buttons)
		actions.hidden = buttons.length === 0
	}

	const message = (text: string, alert = false) =>
		html`<div class="text-body-medium margin-none ${alert ? "content-system-alert" : "content-default"}">
			${text}
		</div>`

	const okButton = () => {
		const ok = button("OK", true)
		on(ok, "click", close)
		return ok
	}

	const askAmount = (data: Loaded, amount: number | null) => {
		const { person, allowed, hard, limits } = data

		const field = html`<div class="flex flex-col items-center gap-medium">
			<label
				class="flex items-center justify-center gap-small text-heading-large content-emphasis btr-send-robux-amount"
			>
				<input
					class="btr-send-robux-input"
					type="text"
					inputmode="numeric"
					autocomplete="off"
					placeholder="0"
					maxlength="9"
					aria-label="Robux to send"
				/>
			</label>
			<div class="flex flex-row flex-wrap justify-center gap-small btr-send-robux-quick"></div>
		</div>`

		req(field, ".btr-send-robux-amount").prepend(robuxIcon("large"))

		const input = req(field, "input")
		input.value = amount ? String(amount) : ""

		const quick = req(field, ".btr-send-robux-quick")
		for (const value of QUICK_AMOUNTS.filter((entry) => entry <= hard.max)) {
			const chip = uiButton({
				label: robuxLabel("", value),
				size: "small",
				onClick: () => {
					input.value = String(value)
					check()
					input.focus()
				},
			})
			quick.append(chip)
		}

		const limitsLine = html`<div
			class="text-caption-medium content-muted margin-none text-align-x-center"
		>
			${limitsText(allowed, limits.parentBound)}
		</div>`

		const problem = html`<div
			class="text-body-small content-system-alert margin-none text-align-x-center btr-send-robux-problem"
			role="alert"
		></div>`

		const cancel = button("Cancel", false)
		const next = button("Next", true)

		const typed = () => parseRobux(input.value)

		const check = (showProblem = false) => {
			const text = amountProblem(typed(), hard)
			next.disabled = !!text
			problem.textContent = showProblem || input.value ? (text ?? "") : ""
			return !text
		}

		on(input, "input", () => {
			const digits = input.value.replace(/\D/g, "")
			if (digits !== input.value) {
				input.value = digits
			}
			check()
		})

		const toConfirm = () => {
			const amount = typed()

			if (check(true) && amount !== null) {
				askConfirm(data, amount)
			}
		}

		on(input, "keydown", (ev: KeyboardEvent) => {
			if (ev.key === "Enter") {
				toConfirm()
			}
		})

		on(cancel, "click", close)
		on(next, "click", toConfirm)

		// With nothing left to send, the limits line already says why.
		show(
			hard.max < MIN_TRANSFER
				? [personRow(person), limitsLine]
				: [personRow(person), field, limitsLine, problem],
			[cancel, next],
		)
		check()
		input.focus()
	}

	const askConfirm = (data: Loaded, amount: number) => {
		const { person, balance } = data

		const summary = html`<div class="flex flex-col gap-medium">
			<div
				class="text-title-large content-emphasis margin-none flex flex-wrap items-center gap-xsmall btr-send-robux-summary"
			>
				Send
			</div>
			<div
				class="radius-medium bg-shift-100 padding-medium flex flex-col gap-small btr-send-robux-card"
			></div>
			<div class="text-body-medium content-default margin-none btr-send-robux-after"></div>
			<div class="text-body-small content-muted margin-none">
				Robux are sent straight away and transfers can't be undone. Only send Robux to people you
				know.
			</div>
		</div>`

		const title = req(summary, ".btr-send-robux-summary")
		const amountLabel = robuxLabel("", amount)
		title.append(amountLabel, ` to ${person.displayName}?`)

		const card = req(summary, ".btr-send-robux-card")
		card.append(personRow(person))

		const facts = [
			person.friends === null ? null : person.friends ? "You're friends" : "You're not friends",
			joinedText(person.created),
		].filter((fact): fact is string => !!fact)

		if (facts.length) {
			card.append(
				html`<div class="text-body-small content-muted margin-none">${facts.join(" · ")}</div>`,
			)
		}

		const after = req(summary, ".btr-send-robux-after")

		if (balance >= amount) {
			after.append(robuxLabel("Your balance after: ", balance - amount))
		} else {
			after.remove()
		}

		const back = button("Back", false)
		const send = button(robuxLabel("Send ", amount), true)
		send.classList.add("btr-send-robux-send")

		on(back, "click", () => askAmount(data, amount))
		on(send, "click", () => !busy && void submit(data, amount))

		show([summary], [back, send])
		// Not the Send button, so a key still held from the last step can't press it.
		content.focus()
	}

	const submit = async (data: Loaded, amount: number) => {
		busy = true
		show([loading()], [])

		let result: TransferResult

		try {
			result = await sendRobuxTransfer(data.person.id, amount, pagePost)
		} finally {
			busy = false
		}

		forgetSentAmounts(data.me)
		showResult(data, amount, result)
	}

	const showResult = (data: Loaded, amount: number, result: TransferResult) => {
		const { person } = data

		if (result.kind === "sent") {
			const text = html`<div
				class="text-body-medium content-default margin-none flex flex-wrap items-center gap-xsmall"
			>
				Sent
			</div>`
			text.append(robuxLabel("", amount), ` to ${person.displayName}.`)
			show([text], [okButton()])
			void getBalance(data.me).then((robux) => robux !== null && setBalance(robux))
			return
		}

		if (result.kind === "parentConsent") {
			const ask = button("Ask a parent", true)
			const notNow = button("Not now", false)

			on(notNow, "click", close)
			on(ask, "click", async () => {
				busy = true
				show([loading()], [])
				const asked = await askParentsToSend(result.transferId, amount, pagePost).finally(() => {
					busy = false
				})

				show(
					[
						message(
							asked
								? "Roblox asked your parents. The Robux are sent once one of them approves."
								: "Roblox couldn't ask your parents. Nothing was sent.",
							!asked,
						),
					],
					[okButton()],
				)
			})

			show(
				[message("A parent has to approve this transfer before it's sent. Ask them now?")],
				[notNow, ask],
			)
			return
		}

		const again = button("Back", false)
		on(again, "click", () => askAmount(data, amount))
		show([message(result.message, true)], result.unsure ? [okButton()] : [again, okButton()])
	}

	const setBalance = (robux: number) => {
		balanceLabel.replaceChildren(robuxIcon(), formatRobux(robux))
	}

	void load(me, recipientId).then((data) => {
		if (!shown.open) {
			return
		}

		if (typeof data === "string") {
			show([message(data, true)], [okButton()])
			return
		}

		setBalance(data.balance)
		askAmount(data, null)
	})
}
