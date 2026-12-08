import { html } from "@/dom/html"

/** The values a select may hold: a table's keys, a list, or a check. */
export type SelectChoices<V extends string> =
	Readonly<Record<V, unknown>> | readonly V[] | ((value: string) => value is V)

const isChoice = <V extends string>(value: string, choices: SelectChoices<V>): value is V => {
	if (typeof choices === "function") {
		return choices(value)
	}

	if (Array.isArray(choices)) {
		return choices.some((choice) => choice === value)
	}

	return Object.hasOwn(choices, value)
}

/** The select's value when it is one of choices, else fallback. */
export const selectValue = <V extends string, F extends V | null>(
	select: HTMLSelectElement,
	choices: SelectChoices<V>,
	fallback: F,
): V | F => {
	const value = select.value
	return isChoice(value, choices) ? value : fallback
}

/** Adds an option for each entry of labels, in their order. */
export const addOptions = (select: HTMLSelectElement, labels: Readonly<Record<string, string>>) => {
	for (const [value, label] of Object.entries(labels)) {
		select.append(html`<option value="${value}">${label}</option>`)
	}
}
