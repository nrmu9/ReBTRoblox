import { html } from "@/core/html"
import { formatRobux, parseRobux } from "@/feat/robux/amounts"
import { getBalance } from "@/feat/robux/balance"
import {
	allowance,
	amountProblem,
	askParentsToSend,
	MIN_TRANSFER,
	sendRobuxTransfer,
	type Allowance,
	type SentAmounts,
	type TransferLimits,
	type TransferResult,
} from "@/feat/robux/transfer"
import {
	forgetSentAmounts,
	getRecipient,
	getSentAmounts,
	getTransferLimits,
	pagePost,
	type Recipient,
} from "@/feat/robux/transferData"

// The Send Robux dialog, built like Roblox's own dialogs: the amount, with
// your limits and balance, then a step that says exactly how much goes to
// whom before anything is sent, then what Roblox answered. Only the Send
// button on that second step sends anything.

const QUICK_AMOUNTS = [25, 50, 100, 200]

const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-medium height-1000 padding-x-medium"

const SMALL_BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-small height-800 padding-x-small bg-action-standard content-action-standard"

/** Roblox's own button state layer, which draws its hover and press. */
const stateLayer = () =>
	html`<div
		aria-hidden="true"
		class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
	></div>`

const robuxIcon = (size: "small" | "medium" | "large" = "small") =>
	html`<span
		aria-hidden="true"
		class="icon icon-regular-robux size-[var(--icon-size-${size})] shrink-0"
	></span>`

const button = (label: string, emphasis: boolean) => {
	const element = html<HTMLButtonElement>`<button
		type="button"
		class="${BUTTON} ${emphasis ? "bg-action-emphasis content-action-emphasis" : "bg-action-standard content-action-standard"} btr-send-robux-action"
	>
		<span class="flex items-center gap-xsmall text-truncate-end text-no-wrap">${label}</span>
	</button>`
	element.prepend(stateLayer())
	return element
}

/** The blue check Roblox puts next to verified names, drawn the same way. */
const VERIFIED_BADGE = `data:image/svg+xml,${encodeURIComponent(
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12"><rect x="1.6" y="1.6" width="8.8" height="8.8" rx="0.6" transform="rotate(15 6 6)" fill="#06f"/><path d="M3.7 6.1l1.5 1.5 3.1-3.2" fill="none" stroke="#f7f7f8" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
)}`

/** A label with the Robux icon before an amount, as Roblox writes prices. */
const robuxLabel = (before: string, robux: number) => {
	const label = html`<span class="flex items-center gap-xsmall text-no-wrap"
		>${before}<span class="flex items-center gap-xxsmall"></span
	></span>`
	label.lastElementChild!.append(robuxIcon(), formatRobux(robux))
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

	const img = row.$req<HTMLImageElement>(".btr-send-robux-headshot")
	if (person.headshot) {
		img.src = person.headshot
	} else {
		img.remove()
	}

	if (!person.verified) {
		row.$req(".btr-send-robux-verified").remove()
	}

	return row
}

const joinedText = (created: Date | null) =>
	created ? `Joined ${created.toLocaleDateString(undefined, { year: "numeric", month: "long" })}` : null

interface Loaded {
	me: number
	person: Recipient
	balance: number
	limits: TransferLimits
	sent: SentAmounts
	allowed: Allowance
}

const load = async (me: number, recipientId: number): Promise<Loaded | string> => {
	const [person, balance, limits, sent] = await Promise.all([
		getRecipient(me, recipientId),
		getBalance(me),
		getTransferLimits(),
		getSentAmounts(me),
	])

	if (!person) {
		return "That person can't be found."
	}

	if (balance === null || !limits || !sent) {
		return "Roblox wouldn't say how much you can send right now. Try again in a moment."
	}

	return { me, person, balance, limits, sent, allowed: allowance(limits, sent, balance) }
}

/** Opens the dialog to send Robux to `recipientId`. */
export const openSendRobux = (me: number, recipientId: number): void => {
	let busy = false

	const overlay = html`<div
		class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop btr-send-robux-overlay"
		data-state="open"
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="btr-send-robux-title"
			class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-send-robux-dialog"
			data-size="Medium"
			tabindex="-1"
		>
			<div class="absolute foundation-web-dialog-close-container">
				<button
					type="button"
					class="foundation-web-close-affordance flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus bg-over-media-100 padding-small radius-circle btr-send-robux-close"
					aria-label="Close"
				>
					<span class="icon icon-regular-x size-[var(--icon-size-medium)]"></span>
				</button>
			</div>
			<div class="padding-x-xlarge padding-top-xlarge padding-bottom-xlarge flex flex-col gap-large">
				<div class="flex flex-row items-center justify-between btr-send-robux-header">
					<h2
						id="btr-send-robux-title"
						class="text-heading-small margin-none flex items-center gap-xsmall"
					>
						<span
							aria-hidden="true"
							class="icon icon-regular-roblox-plus size-[var(--icon-size-large)]"
						></span
						>Send Robux
					</h2>
					<span
						class="flex items-center gap-xsmall text-label-medium content-emphasis btr-send-robux-balance"
					></span>
				</div>
				<div class="flex flex-col gap-large btr-send-robux-body">
					<span class="spinner spinner-default"></span>
				</div>
			</div>
			<div
				class="padding-x-xlarge padding-bottom-xlarge flex flex-row gap-small btr-send-robux-actions"
			></div>
		</div>
	</div>`

	const dialog = overlay.$req("[role=dialog]")
	const closeButton = overlay.$req(".btr-send-robux-close")
	closeButton.prepend(stateLayer())

	const body = overlay.$req(".btr-send-robux-body")
	const actions = overlay.$req(".btr-send-robux-actions")
	const balanceLabel = overlay.$req(".btr-send-robux-balance")

	const close = () => {
		if (busy) {
			return
		}

		document.removeEventListener("keydown", onKey, true)
		overlay.remove()
	}

	const onKey = (ev: KeyboardEvent) => {
		if (ev.key === "Escape") {
			ev.stopPropagation()
			close()
		}
	}

	const show = (content: Element[], buttons: HTMLButtonElement[]) => {
		body.replaceChildren(...content)
		actions.replaceChildren(...buttons)
		actions.hidden = buttons.length === 0
	}

	const message = (text: string, alert = false) =>
		html`<div class="text-body-medium margin-none ${alert ? "content-system-alert" : "content-default"}">
			${text}
		</div>`

	const okButton = () => {
		const ok = button("OK", true)
		ok.$on("click", close)
		return ok
	}

	// Step one: how much.
	const askAmount = (data: Loaded, amount: number | null) => {
		const { person, allowed, limits } = data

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

		field.$req(".btr-send-robux-amount").prepend(robuxIcon("large"))

		const input = field.$req<HTMLInputElement>("input")
		input.value = amount ? String(amount) : ""

		const quick = field.$req(".btr-send-robux-quick")
		for (const value of QUICK_AMOUNTS.filter((entry) => entry <= allowed.max)) {
			const chip = html<HTMLButtonElement>`<button type="button" class="${SMALL_BUTTON}"></button>`
			chip.append(stateLayer(), robuxLabel("", value))
			chip.$on("click", () => {
				input.value = String(value)
				check()
				input.focus()
			})
			quick.append(chip)
		}

		const limitsText = html`<div
			class="text-caption-medium content-muted margin-none text-align-x-center"
		>
			You can send up to ${formatRobux(limits.perTransfer)} Robux at a time,
			${formatRobux(Math.max(0, limits.daily - data.sent.day))} more today and
			${formatRobux(Math.max(0, limits.monthly - data.sent.month))} more this month.
			${limits.parentBound ? "A parent has to approve each transfer." : ""}
		</div>`

		const problem = html`<div
			class="text-body-small content-system-alert margin-none text-align-x-center btr-send-robux-problem"
			role="alert"
		></div>`

		const cancel = button("Cancel", false)
		const next = button("Next", true)

		const typed = () => parseRobux(input.value)

		const check = (showProblem = false) => {
			const text = amountProblem(typed(), allowed)
			next.disabled = !!text
			problem.textContent = showProblem || input.value ? (text ?? "") : ""
			return !text
		}

		input.$on("input", () => {
			const digits = input.value.replace(/\D/g, "")
			if (digits !== input.value) {
				input.value = digits
			}
			check()
		})

		input.$on("keydown", (ev: KeyboardEvent) => {
			if (ev.key === "Enter" && check(true)) {
				askConfirm(data, typed()!)
			}
		})

		cancel.$on("click", close)
		next.$on("click", () => {
			if (check(true)) {
				askConfirm(data, typed()!)
			}
		})

		const content = [personRow(person), field, limitsText, problem]

		if (allowed.max < MIN_TRANSFER) {
			content.splice(1, 1)
		}

		show(content, [cancel, next])
		check(allowed.max < MIN_TRANSFER)
		input.focus()
	}

	// Step two: exactly what is about to happen.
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

		const title = summary.$req(".btr-send-robux-summary")
		const amountLabel = robuxLabel("", amount)
		title.append(amountLabel, ` to ${person.displayName}?`)

		const card = summary.$req(".btr-send-robux-card")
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

		summary.$req(".btr-send-robux-after").append(robuxLabel("Your balance after: ", balance - amount))

		const back = button("Back", false)
		const send = button("", true)
		send.classList.add("btr-send-robux-send")
		send.$req(":scope > span").append(robuxLabel("Send ", amount))

		back.$on("click", () => askAmount(data, amount))
		send.$on("click", () => !busy && void submit(data, amount))

		show([summary], [back, send])
		// Not the Send button, so a key still held from the last step can't press it.
		dialog.focus()
	}

	// Step three: sending, then what Roblox said.
	const submit = async (data: Loaded, amount: number) => {
		busy = true
		show([html`<span class="spinner spinner-default"></span>`], [])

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

			notNow.$on("click", close)
			ask.$on("click", async () => {
				busy = true
				show([html`<span class="spinner spinner-default"></span>`], [])
				const asked = await askParentsToSend(result.transferId, amount, pagePost).finally(() => {
					busy = false
				})

				show(
					[
						message(
							asked
								? "We asked your parents. The Robux are sent once one of them approves."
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
		again.$on("click", () => askAmount(data, amount))
		show([message(result.message, true)], result.unsure ? [okButton()] : [again, okButton()])
	}

	const setBalance = (robux: number) => {
		balanceLabel.replaceChildren(robuxIcon(), formatRobux(robux))
	}

	closeButton.$on("click", close)
	overlay.$on("mousedown", (ev: MouseEvent) => {
		if (ev.target === overlay) {
			close()
		}
	})
	document.addEventListener("keydown", onKey, true)
	actions.hidden = true
	document.body.append(overlay)

	void load(me, recipientId).then((data) => {
		if (!overlay.isConnected) {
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
