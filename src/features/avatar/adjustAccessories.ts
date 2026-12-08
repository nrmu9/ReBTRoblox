import { html } from "@/dom/html"
import { trapScroll } from "@/dom/util"
import { defineFeature } from "@/runtime/define"
import { leave } from "@/dom/leave"
import { injectScript } from "@/platform/messaging"
import { isFlag, isId, isRecord, isText } from "@/platform/pageInput"
import { api, orNull } from "@/api"
import { on } from "@/dom/events"
import { req, findAll } from "@/dom/query"
import { onEscape, rememberFocus } from "@/ui/layers"
import { roundButton } from "@/ui/button"

interface Vector {
	X: number
	Y: number
	Z: number
}

export interface Meta {
	position: Vector
	rotation: Vector
	scale: Vector
	version: number
}

export interface Worn {
	id: number
	name: string
	assetTypeId: number
	assetTypeName: string
	meta: Meta | null
}

const isVector = (value: unknown): value is Vector =>
	isRecord(value) &&
	[value["X"], value["Y"], value["Z"]].every((n) => typeof n === "number" && Number.isFinite(n))

const isMeta = (value: unknown): value is Meta =>
	isRecord(value) &&
	isVector(value["position"]) &&
	isVector(value["rotation"]) &&
	isVector(value["scale"]) &&
	typeof value["version"] === "number"

const wornList = (list: unknown): Worn[] =>
	Array.isArray(list)
		? list
				.slice(0, 100)
				.filter(
					(item): item is Worn =>
						isRecord(item) &&
						isId(item["id"]) &&
						isText(item["name"]) &&
						isId(item["assetTypeId"]) &&
						isText(item["assetTypeName"]) &&
						(item["meta"] === null || isMeta(item["meta"])),
				)
		: []

interface Range {
	min: number
	max: number
}

/** Keyed by group, such as position, then by axis. Roblox may leave any out. */
type Bounds = Partial<Record<string, Partial<Record<string, Range>>>>

const recordAt = (value: unknown, key: string): Record<string, unknown> => {
	const found = isRecord(value) ? value[key] : null
	return isRecord(found) ? found : {}
}

const DEFAULT_META = (): Meta => ({
	position: { X: 0, Y: 0, Z: 0 },
	rotation: { X: 0, Y: 0, Z: 0 },
	scale: { X: 1, Y: 1, Z: 1 },
	version: 1,
})

/** avatar-rules keys the limits by type name without spaces, like xPosition. */
const readBounds = (rules: unknown): Record<string, Bounds> => {
	const out: Record<string, Bounds> = {}
	const lower = recordAt(rules, "accessoryRefinementLowerBounds")
	const upper = recordAt(rules, "accessoryRefinementUpperBounds")

	for (const typeName of Object.keys(lower)) {
		const bounds: Bounds = {}
		const groups = recordAt(lower, typeName)
		const upperGroups = recordAt(upper, typeName)

		for (const group of Object.keys(groups)) {
			const ranges: Partial<Record<string, Range>> = {}
			const upperValues = recordAt(upperGroups, group)

			for (const [key, min] of Object.entries(recordAt(groups, group))) {
				ranges[key.slice(0, 1).toUpperCase()] = {
					min: Number(min),
					max: Number(upperValues[key] ?? min),
				}
			}

			bounds[group] = ranges
		}

		out[typeName] = bounds
	}

	return out
}

const round = (value: number, step: number) => Math.round(value / step) * step

let panel: HTMLElement | null = null

// Kept outside the panel, which redraws when the editor sends the saved list.
const statuses = new Map<number, { text: string; failed?: boolean }>()

const setStatus = (assetId: number, text: string, failed = false) => {
	statuses.set(assetId, { text, failed })
	const status = panel?.querySelector(`.btr-adjust-item[data-id="${assetId}"] .btr-adjust-status`)

	if (status) {
		status.textContent = text
		status.classList.toggle("btr-adjust-failed", failed)
	}
}
let rulesPromise: Promise<Record<string, Bounds>> | null = null
const getBounds = () => (rulesPromise ??= orNull(api.avatar.rules()).then(readBounds))

const EASE = "cubic-bezier(0.2, 0, 0, 1)"

/** Animated by script because Firefox lacks interpolate-size, so CSS can't animate to height: auto. */
const slideOpen = (item: HTMLDetailsElement) => {
	const panel = req(item, ".btr-adjust-panel")
	let running: Animation | null = null

	on(req(item, "summary"), "click", (ev: Event) => {
		ev.preventDefault()

		const opening = !item.classList.contains("btr-adjust-expanded")
		item.classList.toggle("btr-adjust-expanded", opening)

		if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
			item.open = opening
			return
		}

		// Starts from where a running slide got to, so a quick second click reverses it.
		const from = running ? panel.getBoundingClientRect().height : opening ? 0 : panel.offsetHeight
		running?.cancel()
		item.open = true

		const to = opening ? panel.scrollHeight : 0
		const animation = panel.animate(
			[
				{ height: `${from}px`, opacity: opening ? 0 : 1 },
				{ height: `${to}px`, opacity: opening ? 1 : 0 },
			],
			{ duration: 220, easing: EASE },
		)

		running = animation
		animation.onfinish = () => {
			running = null
			item.open = opening
		}
	})
}

const SLIDERS = [
	{ group: "position", label: "Position", step: 0.01, axes: ["X", "Y", "Z"] },
	{ group: "rotation", label: "Rotation", step: 1, axes: ["X", "Y", "Z"] },
	{ group: "scale", label: "Size", step: 0.01, axes: ["X"] },
] as const

const render = async (list: Worn[]) => {
	if (!panel) {
		return
	}

	const bounds = await getBounds()
	const body = req(panel, ".btr-adjust-body")
	const open = new Set(
		findAll<HTMLElement>(body, ".btr-adjust-item.btr-adjust-expanded").map((x) => x.dataset["id"]),
	)
	const focused = (document.activeElement as HTMLElement | null)?.dataset?.["key"]

	body.replaceChildren()

	if (!list.length) {
		body.append(html`<p class="btr-adjust-empty">Wear a hat or another accessory to adjust it here.</p>`)
		return
	}

	for (const [index, asset] of list.entries()) {
		const limits = bounds[asset.assetTypeName.replace(/\s/g, "")]
		const meta = asset.meta ? structuredClone(asset.meta) : DEFAULT_META()
		const item = html<HTMLDetailsElement>`<details class="btr-adjust-item">
			<summary>
				<span class="btr-adjust-name">${asset.name}</span
				><span class="btr-adjust-type"
					>${asset.assetTypeName.replace(/([a-z])([A-Z])/g, "$1 $2")}</span
				><span class="btr-adjust-chevron" aria-hidden="true"></span>
			</summary>
			<div class="btr-adjust-panel">
				<div class="btr-adjust-controls"></div>
				<div class="btr-adjust-foot">
					<span class="btr-adjust-status" aria-live="polite"></span>
					<button type="button" class="btr-adjust-reset">Reset</button>
				</div>
			</div>
		</details>`

		item.dataset["id"] = String(asset.id)
		item.open = open.size ? open.has(String(asset.id)) : index === 0
		item.classList.toggle("btr-adjust-expanded", item.open)
		slideOpen(item)

		const controls = req(item, ".btr-adjust-controls")
		const status = req(item, ".btr-adjust-status")

		if (!limits) {
			controls.append(html`<p class="btr-adjust-empty">Roblox doesn't limit this type.</p>`)
		}

		const known = statuses.get(asset.id)
		status.textContent = known?.text ?? ""
		status.classList.toggle("btr-adjust-failed", !!known?.failed)

		const save = () => {
			setStatus(asset.id, "Saving…")
			injectScript.send("adjustAsset", asset.id, meta)
		}

		for (const slider of limits ? SLIDERS : []) {
			const group = html`<fieldset class="btr-adjust-group"><legend>${slider.label}</legend></fieldset>`

			for (const axis of slider.axes) {
				const range = limits?.[slider.group]?.[axis]

				if (!range) {
					continue
				}

				const key = `${asset.id}-${slider.group}-${axis}`
				const value = meta[slider.group][axis]
				const row = html`<label class="btr-adjust-row">
					<span class="btr-adjust-axis">${slider.group === "scale" ? "" : axis}</span>
					<input
						type="range"
						min="${range.min}"
						max="${range.max}"
						step="${slider.step}"
						value="${value}"
						aria-label="${slider.label}${slider.group === "scale" ? "" : ` ${axis}`} of ${asset.name}"
					/>
					<output></output>
				</label>`

				const input = req<HTMLInputElement>(row, "input")
				const output = req(row, "output")
				input.dataset["key"] = key

				const show = () => {
					const number = Number(input.value)
					output.textContent =
						slider.group === "rotation"
							? `${Math.round(number)}°`
							: slider.group === "scale"
								? `${Math.round(number * 100)}%`
								: number.toFixed(2)
				}

				on(input, "input", show)
				on(input, "change", () => {
					const number = round(Number(input.value), slider.step)

					if (slider.group === "scale") {
						meta.scale = { X: number, Y: number, Z: number }
					} else {
						meta[slider.group][axis] = number
					}

					save()
				})

				show()
				group.append(row)

				if (focused === key) {
					queueMicrotask(() => input.focus())
				}
			}

			controls.append(group)
		}

		on(req(item, ".btr-adjust-reset"), "click", () => {
			Object.assign(meta, DEFAULT_META())
			save()
		})

		body.append(item)
	}
}

let lastList: Worn[] = []

const openPanel = (list: Worn[]) => {
	lastList = list

	if (!panel) {
		panel = html`<div class="btr-adjust" role="dialog" aria-labelledby="btr-adjust-title">
			<div class="btr-adjust-head">
				<strong id="btr-adjust-title">Adjust accessories</strong>
			</div>
			<div class="btr-adjust-body"></div>
		</div>`

		const layer = new AbortController()
		const restoreFocus = rememberFocus()
		const shown = panel

		const close = () => {
			if (shown.contains(document.activeElement)) {
				restoreFocus()
			}

			layer.abort()
			leave(shown)
			panel = null
		}

		const closeButton = roundButton({ icon: "regular-x", label: "Close", onClick: close })
		req(panel, ".btr-adjust-head").append(closeButton)

		trapScroll(panel)
		onEscape(close, layer.signal)
		document.body.append(panel)
		closeButton.focus({ preventScroll: true })
	}

	void render(list)
}

let listening = false

const initAdjustAccessories = () => {
	if (listening) {
		return
	}

	listening = true
	injectScript.listen("adjustOpen", (list) => openPanel(wornList(list)))

	injectScript.listen("adjustWorn", (list) => {
		lastList = wornList(list)

		if (panel && !panel.querySelector("input:active")) {
			void render(lastList)
		}
	})

	injectScript.listen("adjustResult", (assetId, ok) => {
		if (!isId(assetId) || !isFlag(ok)) {
			return
		}

		setStatus(assetId, ok ? "Saved" : "Roblox didn't take that change", !ok)

		if (!ok) {
			void render(lastList)
		}
	})
}

/** An Adjust panel to move, rotate and resize worn accessories, saved through the editor. */
export const adjustAccessoriesFeature = defineFeature({
	id: "adjustAccessories",
	pages: "avatar",
	// The page world's hook stays in the editor once installed.
	live: false,
	page: { name: "adjustAccessories", eager: true },
	run: initAdjustAccessories,
})
