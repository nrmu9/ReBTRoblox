import { html } from "@/core/html"
import { trapScroll } from "@/core/dom"
import { selectUpgrader } from "@/feat/settingsPanel/select"

export interface Shell {
	root: HTMLElement
	tabs: HTMLElement
	panels: Record<string, HTMLElement>
	/** A button beside the close button, hidden until used. */
	action: HTMLButtonElement
	selectTab: (name: string) => void
	onClose: (fn: () => void) => void
	/** Aborts when the shell closes. */
	signal: AbortSignal
	/** Gives a select in the shell the settings panel's dropdown. */
	upgradeSelect: (select: HTMLSelectElement) => void
}

interface Open {
	root: HTMLElement
	close: () => void
}

const stack: Open[] = []

// How long the open and close fades take, from the stylesheet.
const FADE = 120

export const openShell = (options: {
	title: string
	subtitle: string
	subtitleHref?: string | undefined
	tabs: ReadonlyArray<readonly [string, string]>
	/** Called whenever a tab is shown. */
	onTab: (name: string, panel: HTMLElement) => void
}): Shell => {
	const below = stack.at(-1)
	const opener = document.activeElement as HTMLElement | null
	const root = html`<div class="btr-settings-modal btr-activity-modal">
		<div class="btr-activity" role="dialog" aria-modal="true" aria-labelledby="btr-activity-title">
			<header class="btr-activity-header">
				<div>
					<h2 id="btr-activity-title" class="btr-activity-title">${options.title}</h2>
					<div class="btr-activity-subtitle"></div>
				</div>
				<button type="button" class="btr-activity-watch" aria-pressed="false" hidden></button>
				<button
					type="button"
					class="btr-settings-icon-button btr-activity-close"
					aria-label="Close"
					title="Close"
				>
					<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
						<path
							d="M6 6l12 12M18 6L6 18"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
						/>
					</svg>
				</button>
			</header>
			<div class="btr-activity-tabs" role="tablist"></div>
			<div class="btr-activity-body"></div>
		</div>
	</div>`

	trapScroll(root, { covers: true })

	// A picture that fails leaves the empty circle behind it rather than a broken image.
	// Most start loading before they're added, so a failure can come before the listener can see it.
	const blank = (img: HTMLImageElement) => img.removeAttribute("src")
	const guard = (img: HTMLImageElement) => {
		if (img.getAttribute("src") && img.complete && !img.naturalWidth) {
			blank(img)
		}
	}

	root.addEventListener("error", (ev) => ev.target instanceof HTMLImageElement && blank(ev.target), true)

	new MutationObserver((records) => {
		for (const record of records) {
			for (const node of record.addedNodes) {
				if (node instanceof HTMLImageElement) {
					guard(node)
				} else if (node instanceof Element) {
					node.querySelectorAll("img").forEach(guard)
				}
			}
		}
	}).observe(root, { childList: true, subtree: true })

	const subtitle = root.$req(".btr-activity-subtitle")
	if (options.subtitleHref) {
		const link = html`<a class="btr-activity-subtitle-link" href="${options.subtitleHref}">
			<span></span>
			<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
				<path
					d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
		</a>`
		link.$req("span").textContent = options.subtitle
		subtitle.append(link)
	} else {
		subtitle.textContent = options.subtitle
	}

	// Matches the page's theme, as the settings panel does.
	root.classList.toggle("btr-dark-theme", !!document.querySelector(".dark-theme:not(.btr-settings-modal)"))

	const tabs = root.$req(".btr-activity-tabs")
	const body = root.$req(".btr-activity-body")
	const panels: Record<string, HTMLElement> = {}

	for (const [name, label] of options.tabs) {
		const button = html`<button type="button" role="tab" data-tab="${name}">${label}</button>`
		button.$on("click", () => selectTab(name))
		tabs.append(button)

		panels[name] = html`<div class="btr-activity-panel" data-tab="${name}" role="tabpanel"></div>`
		body.append(panels[name])
	}

	const selectTab = (name: string) => {
		for (const button of tabs.$findAll<HTMLElement>("[data-tab]")) {
			const selected = button.dataset.tab === name
			button.setAttribute("aria-selected", String(selected))
			button.tabIndex = selected ? 0 : -1
		}

		for (const [panelName, panel] of Object.entries(panels)) {
			panel.hidden = panelName !== name
		}

		options.onTab(name, panels[name])
	}

	// Only the selected tab is in the tab order; arrows move between them.
	tabs.$on("keydown", (ev: KeyboardEvent) => {
		const buttons = tabs.$findAll<HTMLElement>("[data-tab]")
		let current = 0

		buttons.forEach((button, i) => {
			if (button.getAttribute("aria-selected") === "true") {
				current = i
			}
		})
		const next =
			ev.key === "ArrowRight"
				? (current + 1) % buttons.length
				: ev.key === "ArrowLeft"
					? (current - 1 + buttons.length) % buttons.length
					: ev.key === "Home"
						? 0
						: ev.key === "End"
							? buttons.length - 1
							: -1

		if (next >= 0) {
			ev.preventDefault()
			selectTab(buttons[next].dataset.tab!)
			buttons[next].focus()
		}
	})

	const closers: Array<() => void> = []
	const lifetime = new AbortController()
	closers.push(() => lifetime.abort())
	const upgradeSelect = selectUpgrader(root, body, lifetime.signal)

	const close = () => {
		if (stack.at(-1)?.root !== root) {
			return
		}

		stack.pop()

		for (const fn of closers) {
			fn()
		}

		// The one below shows again under this one as it fades out.
		if (below) {
			below.root.style.display = ""
		}

		root.classList.remove("btr-settings-open")
		document.removeEventListener("keydown", onKey, true)
		setTimeout(() => root.remove(), 320)
		opener?.focus()
	}

	const onKey = (ev: KeyboardEvent) => {
		const search = ev.target instanceof HTMLInputElement && ev.target.type === "search" ? ev.target : null

		// A search with text clears first, then the next Escape closes.
		if (ev.key === "Escape" && search?.value && root.contains(search)) {
			ev.preventDefault()
			ev.stopPropagation()
			search.value = ""
			search.dispatchEvent(new Event("input", { bubbles: true }))
			return
		}

		// Handled already when it closed an open dropdown.
		if (ev.key === "Escape" && stack.at(-1)?.root === root && !ev.defaultPrevented) {
			ev.stopPropagation()
			close()
		}
	}

	document.addEventListener("keydown", onKey, true)
	root.$req(".btr-activity-close").$on("click", close)
	root.$on("click", (ev: MouseEvent) => {
		if (ev.target === root) {
			close()
		}
	})

	stack.push({ root, close })
	document.body.append(root)
	root.$req<HTMLElement>(".btr-activity-close").focus()

	// A later frame than the mount, or there is no start to transition from.
	requestAnimationFrame(() => root.classList.add("btr-settings-open"))

	// The one below is hidden once covered, as its backdrop would still catch clicks.
	if (below) {
		setTimeout(() => {
			if (stack.at(-1)?.root === root) {
				below.root.style.display = "none"
			}
		}, FADE)
	}

	return {
		root,
		tabs,
		panels,
		action: root.$req<HTMLButtonElement>(".btr-activity-watch"),
		selectTab,
		onClose: (fn) => closers.push(fn),
		signal: lifetime.signal,
		upgradeSelect,
	}
}
