import { api, orNull } from "@/api"
import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { RobloxApi } from "@/api/RobloxApi"
import { isRecord } from "@/api/check"
import { on } from "@/dom/events"
import { findAll, req } from "@/dom/query"

// Roblox's keys end in this, such as headColor3; the inputs are named without it.
const COLOR_SUFFIX = "Color3"
const INPUT_PREFIX = "btr-color-"

// The page world says when the editor itself set colors, which only the open picker shows.
let onEditorChange: (() => void) | null = null
let listening = false

const listenForEditorChanges = () => {
	if (!listening) {
		listening = true
		injectScript.listen("updateBodyColors", () => onEditorChange?.())
	}
}

/** The avatar's body colours as hex, by part ("headColor3" and so on). */
const colorsOf = (json: unknown): Record<string, string> => {
	const colors = isRecord(json) && isRecord(json["bodyColor3s"]) ? json["bodyColor3s"] : {}
	return Object.fromEntries(
		Object.entries(colors).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
	)
}

const mountPicker = async (container: HTMLElement, signal: AbortSignal) => {
	const bodyColor3s = colorsOf(await RobloxApi.avatar.getCurrentAvatar())

	if (signal.aborted) {
		return
	}

	const selector = html`
		<div class="btr-color-selector">
			<input type="color" class="btr-color-head" />
			<input type="color" class="btr-color-torso" />
			<input type="color" class="btr-color-leftArm" />
			<input type="color" class="btr-color-rightArm" />
			<input type="color" class="btr-color-leftLeg" />
			<input type="color" class="btr-color-rightLeg" />
		</div>
	`

	const inputs: Record<string, HTMLInputElement> = {}
	let debounce = 0

	onEditorChange = async () => {
		const deb = ++debounce
		const newColor3s = colorsOf(await RobloxApi.avatar.getCurrentAvatar())

		if (debounce === deb) {
			for (const [name, oldColor] of Object.entries(bodyColor3s)) {
				const newColor = newColor3s[name]
				const input = inputs[name.slice(0, -COLOR_SUFFIX.length)]

				if (newColor && input && newColor.toLowerCase() !== oldColor.toLowerCase()) {
					bodyColor3s[name] = newColor
					input.value = `#${newColor}`
				}
			}
		}
	}

	const setBodyColors = async () => {
		const json = await orNull(api.avatar.setBodyColors({ bodyColor3s }))

		if (json && !json["errors"]) {
			injectScript.send("forceRefreshThumbnail")
		} else {
			injectScript.send("skinColorError")
		}
	}

	for (const input of findAll<HTMLInputElement>(selector, "input")) {
		const name = input.className.slice(INPUT_PREFIX.length)
		const key = `${name}${COLOR_SUFFIX}`

		input.value = `#${bodyColor3s[key]}`
		inputs[name] = input

		on(input, "change", () => {
			const color = input.value.slice(1)

			if (bodyColor3s[key]?.toLowerCase() !== color.toLowerCase()) {
				bodyColor3s[key] = color
				void setBodyColors()
			}
		})
	}

	req(container, ".section-content").prepend(
		selector,
		html`<hr style="margin-top:40px;margin-bottom:30px;" />`,
	)
}

/** Color pickers for each body part above the editor's swatches, for any color at all. */
export const fullRangeBodyColorsFeature = defineFeature({
	id: "fullRangeBodyColors",
	pages: "avatar",
	// The page world's hooks stay in the editor once installed.
	live: false,
	page: { name: "fullRangeBodyColors", eager: true },
	async run(ctx) {
		listenForEditorChanges()

		const container = await ctx.waitFor<HTMLElement>("#bodyColors")

		if (container) {
			await mountPicker(container, ctx.signal)
		}
	},
})
