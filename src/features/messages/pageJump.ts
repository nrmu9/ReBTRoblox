import { defineFeature } from "@/runtime/define"
import { textInput } from "@/ui/input"
import { find } from "@/dom/query"

const INPUT = ".btr-page-jump"
const LAST_PAGE_ICON = ".private-message-page .icon-filled-chevron-large-right-to-line"

/** The pager labels itself "3 / 18"; the second number is the page count. */
const readTotalPages = (pager: HTMLElement) => {
	for (let i = 0; i < pager.children.length; i++) {
		const match = pager.children[i]?.textContent?.match(/^\s*\d+\s*\/\s*(\d+)\s*$/)
		if (match) {
			return Number(match[1])
		}
	}

	return 0
}

/** Paging lives in the hash as #!/<tab>?page=N, so keep whichever tab is open. */
const currentTab = () => location.hash.match(/^#!\/([a-z]+)/i)?.[1] ?? "inbox"

// React drives paging off the hash, so setting it is enough to jump.
const addPageJump = (pager: HTMLElement) => {
	if (find(pager, INPUT)) {
		return
	}

	const total = readTotalPages(pager)
	const { element, input } = textInput({
		label: "Jump to page",
		placeholder: "→",
		size: "small",
		inputMode: "numeric",
		className: "btr-page-jump",
	})

	element.title = total ? `Jump to page (1 to ${total})` : "Jump to page"

	input.addEventListener("keydown", (event: KeyboardEvent) => {
		if (event.key !== "Enter") {
			return
		}

		const page = Math.floor(Number(input.value))
		const max = readTotalPages(pager)
		input.value = ""

		if (Number.isFinite(page) && page >= 1 && (!max || page <= max)) {
			location.hash = `#!/${currentTab()}?page=${page}`
		}
	})

	pager.append(element)
}

/** A box in the pager to type a page number into. */
export const pageJumpFeature = defineFeature({
	id: "messagesPageJump",
	settings: ["messages.enabled", "messages.pageJump"],
	pages: "messages",
	run(ctx) {
		ctx.watch(LAST_PAGE_ICON, (icon) => {
			const pager = icon.closest("button")?.parentElement

			if (pager) {
				addPageJump(pager)
			}
		})

		ctx.signal.addEventListener(
			"abort",
			() => document.querySelectorAll(INPUT).forEach((x) => x.remove()),
			{
				once: true,
			},
		)
	},
})
