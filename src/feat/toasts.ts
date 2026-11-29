export const toastArea = (): HTMLElement => {
	let area = document.querySelector<HTMLElement>(".btr-toasts")

	if (!area) {
		area = document.createElement("div")
		area.className = "btr-toasts"
		document.body.append(area)
	}

	return area
}
