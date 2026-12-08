// Roblox's Next.js pages set the body's theme classes from an inline script in the head. It waits for the
// body by watching the root for added children. If another extension adds one first, the script looks for
// the body too early and throws, which leaves the header unstyled. Run again once the body exists, it works.
const THEME_SCRIPT = "colorModeThemeOverride"

const hasTheme = (body: HTMLElement) =>
	body.classList.contains("light-theme") || body.classList.contains("dark-theme")

const rerun = () => {
	const body = document.body

	if (!body || hasTheme(body)) {
		return
	}

	const original = Array.from(document.head.getElementsByTagName("script")).find(
		(script) => !script.src && script.textContent.includes(THEME_SCRIPT),
	)

	if (!original) {
		return
	}

	const script = document.createElement("script")
	script.nonce = original.nonce
	script.textContent = original.textContent
	document.head.append(script)
	script.remove()
}

/** Gives Roblox's theme script another go once the body exists, if its first one failed. */
export const repairThemeScript = () => {
	if (document.body) {
		return
	}

	const observer = new MutationObserver(() => {
		if (document.body) {
			observer.disconnect()
			// After Roblox's own observer, which is called after this one.
			queueMicrotask(rerun)
		}
	})

	observer.observe(document.documentElement, { childList: true })
}
