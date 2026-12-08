import { html } from "@/dom/html"
import { formatNumber, must } from "@/util"
import { parseCustomRate, RobuxToCash } from "@/features/robux/robuxToCash"
import { SETTINGS } from "@/platform/settings"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { on } from "@/dom/events"
import { req } from "@/dom/query"

export const robuxToCashRow = () =>
	html`<div
		class="btr-setting-row btr-setting-row-block"
		data-search="robux cash currency conversion rate price money"
	>
		<div class="btr-setting-text">
			<span class="btr-setting-label">Conversion Rate</span>
			<span class="btr-setting-desc">Shows Robux prices in real money</span>
		</div>
		<button type="button" class="btr-setting-reset" path="general.robuxToUSDRate">Reset</button>
		<div class="btr-setting-selects">
			<span class="btr-select"
				><select id="btr-robuxToCash-currency" aria-label="Currency"></select
			></span>
			<span class="btr-select"><select id="btr-robuxToCash-rate" aria-label="Rate"></select></span>
		</div>
		<label class="btr-robuxToCash-custom" hidden>
			<input
				id="btr-robuxToCash-custom"
				class="btr-exp-input"
				type="text"
				inputmode="decimal"
				spellcheck="false"
				autocomplete="off"
			/>
			<span class="btr-robuxToCash-custom-unit"></span>
		</label>
	</div>`

export const setupRobuxToCash = (modal: OpenSettingsModal) => {
	const currencySelect = req(modal.settingsDiv, "#btr-robuxToCash-currency") as HTMLSelectElement
	const rateSelect = req(modal.settingsDiv, "#btr-robuxToCash-rate") as HTMLSelectElement

	const currencies = Object.values(RobuxToCash.Currencies)

	for (const currency of currencies.filter((x) => !x.usdRate)) {
		currencySelect.append(html<HTMLOptionElement>`<option>${currency.name}</option>`)
	}

	for (const currency of currencies
		.filter((x) => x.usdRate)
		.toSorted((a, b) => ((a.name ?? "") < (b.name ?? "") ? -1 : 1))) {
		currencySelect.append(
			html<HTMLOptionElement>`<option
				title="Estimated from the USD to ${currency.name} exchange rate on ${RobuxToCash.UpdateDate}"
				value="${currency.name}"
			>
				${currency.name}*
			</option>`,
		)
	}

	const customField = req(modal.settingsDiv, ".btr-robuxToCash-custom")
	const customInput = req(customField, "input") as HTMLInputElement

	const setRate = () => {
		// Read first because saving the amount below redraws the list back to the saved rate.
		const value = rateSelect.value
		const option = RobuxToCash.Options[value]

		// Custom starts at the rate in use, so prices don't drop to nothing meanwhile.
		if (option?.label === "Custom" && !parseCustomRate(SETTINGS.get("general.robuxToCashCustom"))) {
			const previous = RobuxToCash.getSelectedOption()

			if (previous.name !== "none" && previous.label !== "Custom") {
				const perThousand = (previous.cash * 1000) / previous.robux / 100
				SETTINGS.set("general.robuxToCashCustom", String(Math.round(perThousand * 100) / 100))
			}
		}

		SETTINGS.set("general.robuxToUSDRate", value)
	}

	on(customInput, "change", () => {
		const amount = parseCustomRate(customInput.value)
		customInput.classList.toggle("btr-exp-invalid", !amount && customInput.value.trim() !== "")

		if (amount || customInput.value.trim() === "") {
			SETTINGS.set("general.robuxToCashCustom", amount ? String(amount) : "")
		}
	})

	on(currencySelect, "change", () => {
		SETTINGS.set(
			"general.robuxToUSDRate",
			must(RobuxToCash.OptionLists[currencySelect.value]?.[0], "rate option").name,
		)
	})

	on(rateSelect, "change", setRate)

	const updateRate = () => {
		const current = RobuxToCash.getSelectedOption()
		const name = must(current.currency.name, "currency name")
		currencySelect.value = name

		// A name saved before the package change resolves to today's option. Save that.
		if (current.name !== SETTINGS.get("general.robuxToUSDRate") && current.name !== "none") {
			SETTINGS.set("general.robuxToUSDRate", current.name)
			return
		}

		rateSelect.replaceChildren()
		let selected = false

		for (const option of RobuxToCash.OptionLists[name] ?? []) {
			let fullText = ""

			if (option.name === "none") {
				fullText = "No currency selected"
			} else if (option.label === "Custom" && !option.cash) {
				fullText = "Custom"
			} else {
				const cash = `${option.currency.symbol}${formatNumber((option.cash / 100).toFixed(option.currency.numFractions))}`
				const usd =
					option.usdCash !== undefined
						? ` ≈ US$${formatNumber((option.usdCash / 100).toFixed(2))}`
						: ""

				fullText = `${option.label} (${cash}${usd} = R$${formatNumber(option.robux)})`
			}

			rateSelect.append(html<HTMLOptionElement>`<option value="${option.name}">${fullText}</option>`)

			if (option.name === SETTINGS.get("general.robuxToUSDRate")) {
				selected = true
			}
		}

		if (selected) {
			rateSelect.value = SETTINGS.get("general.robuxToUSDRate")
		} else {
			rateSelect.value = rateSelect.options[0]?.value ?? ""
			setRate()
		}

		rateSelect.disabled = name === "None"

		const custom = RobuxToCash.getSelectedOption().label === "Custom"
		customField.hidden = !custom

		if (custom) {
			req(customField, ".btr-robuxToCash-custom-unit").textContent = `${name} for 1,000 Robux`
			customInput.setAttribute("aria-label", `${name} for 1,000 Robux`)
			customInput.placeholder = "3.80"

			// Not while it is being typed in.
			if (document.activeElement !== customInput) {
				customInput.value = SETTINGS.get("general.robuxToCashCustom")
				customInput.classList.remove("btr-exp-invalid")
			}
		}
	}

	SETTINGS.onChange("general.robuxToUSDRate", updateRate)
	SETTINGS.onChange("general.robuxToCashCustom", updateRate)
	updateRate()
}
