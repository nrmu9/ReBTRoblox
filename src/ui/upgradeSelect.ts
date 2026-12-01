import type { Dropdown, DropdownForOptions } from "@/ui/dropdown"

/**
 * Shows a select as Roblox's dropdown, put after it once that has loaded; the select stays as the
 * value and its change events. Resolves with the dropdown, for code that sets the value itself.
 */
export const upgradeSelect = (select: HTMLSelectElement, options: DropdownForOptions): Promise<Dropdown> => {
	// Hidden at once, so the plain select never shows while the dropdown loads.
	select.classList.add("btr-picker-model")

	return import("@/ui/dropdown").then(({ dropdownFor }) => {
		const shown = dropdownFor(select, options)
		select.after(shown.element)
		return shown
	})
}
