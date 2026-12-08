import { html } from "@/dom/html"
import {
	intervalsFor,
	PRESENCE_EVERY,
	sharedInterval,
	SPEED_KEYS,
	SPEEDS,
	speedOf,
	type Load,
	type SpeedKey,
	type Watchable,
} from "@/features/activity/schedule"
import {
	currentLoad,
	globalFactor,
	globalSpeed,
	onSpeedsChange,
	ownSpeed,
	setGlobalSpeed,
	setOwnSpeed,
} from "@/features/activity/speeds"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { selectValue } from "@/dom/select"
import { must } from "@/util"

const LEVELS = [
	{ name: "Light", note: "" },
	{ name: "Moderate", note: "" },
	{
		name: "Heavy",
		note: "Roblox may sometimes ask ReBTRoblox to slow down. It waits as long as Roblox says, then continues.",
	},
	{
		name: "Very heavy",
		note: "Expect Roblox to slow you down often. This can also make Roblox pages slower for you. Try a slower speed for everyone or for some people.",
	},
] as const

const BEHIND = "That's more than ReBTRoblox runs in a minute, so some checks will come later than set."

const span = (ms: number) => {
	const minutes = Math.round(ms / 60e3)

	if (minutes < 60) {
		return `${minutes} min`
	}

	const hours = minutes / 60
	return Number.isInteger(hours) ? `${hours} h` : `${hours.toFixed(1)} h`
}

const range = (low: number, high: number) =>
	span(low) === span(high) ? span(low) : `${span(low)} to ${span(high)}`

/** What a speed means, in the checks people notice most. */
const describe = (factor: number) => {
	const playing = intervalsFor(2, factor)
	const offline = intervalsFor(0, factor)
	const online = intervalsFor(1, factor)

	return (
		`Who's online every ${span(sharedInterval(PRESENCE_EVERY, globalFactor()))}, ` +
		`friends every ${range(online.friends, offline.friends)}, ` +
		`badges every ${range(playing.badges, offline.badges)}, ` +
		`followers every ${range(online.follows, offline.follows)}`
	)
}

const loadText = (load: Load) => {
	const perMinute = load.requestsPerMinute
	const amount = perMinute < 1 ? "Under 1 request" : `About ${Math.round(perMinute)} requests`
	return `${amount} a minute to Roblox · ${LEVELS[load.level].name}`
}

export const loadMeter = (signal: AbortSignal) => {
	const meter = html`<div class="btr-speed-load" role="status">
		<span class="btr-speed-dot" aria-hidden="true"></span>
		<span class="btr-speed-load-text"></span>
		<p class="btr-speed-warning">
			<span class="btr-speed-warning-text"></span
			><button type="button" class="btr-speed-slower">Switch to Normal</button>
		</p>
	</div>`

	const slower = req(meter, "button.btr-speed-slower")
	on(slower, "click", () => setGlobalSpeed("normal"))

	const update = () => {
		const load = currentLoad()
		const notes = [LEVELS[load.level].note, load.behind ? BEHIND : ""].filter(Boolean)

		meter.dataset["level"] = String(load.level)
		req(meter, ".btr-speed-load-text").textContent = loadText(load)
		req(meter, ".btr-speed-warning-text").textContent = notes.join(" ")
		req(meter, ".btr-speed-warning").hidden = !notes.length
		// Only offered when Normal is actually slower than what's set.
		slower.hidden = load.level < 2 || globalFactor() >= 1
	}

	const stop = onSpeedsChange(update)
	signal.addEventListener("abort", stop, { once: true })
	update()

	return meter
}

/** The speed everything follows unless set on its own. */
export const globalSpeedControl = (signal: AbortSignal) => {
	const control = html`<div class="btr-speed">
		<div class="btr-speed-head">
			<span class="btr-setting-label">Checking Speed</span>
			<span class="btr-speed-value"></span>
		</div>
		<input
			type="range"
			class="btr-speed-range"
			min="0"
			max="${String(SPEEDS.length - 1)}"
			step="1"
			aria-label="Checking speed"
		/>
		<div class="btr-speed-ticks" aria-hidden="true"></div>
		<span class="btr-setting-desc btr-speed-desc"></span>
	</div>`

	const input = req(control, "input.btr-speed-range")
	const ticks = req(control, ".btr-speed-ticks")

	for (const speed of SPEEDS) {
		const tick = html<HTMLButtonElement>`<button type="button" tabindex="-1">${speed.label}</button>`
		on(tick, "click", () => setGlobalSpeed(speed.key))
		ticks.append(tick)
	}

	const show = (index: number) => {
		const speed = must(SPEEDS[index], "speed")
		input.value = String(index)
		input.style.setProperty("--btr-speed-fill", `${(index / (SPEEDS.length - 1)) * 100}%`)
		req(control, ".btr-speed-value").textContent = speed.label
		req(control, ".btr-speed-desc").textContent = describe(speed.factor)
		ticks
			.querySelectorAll("button")
			.forEach((tick, i) => tick.toggleAttribute("data-current", i === index))
	}

	const indexOf = (key: SpeedKey) => SPEEDS.findIndex((speed) => speed.key === key)

	// Dragging only previews. The setting is written once it's let go.
	on(input, "input", () => show(Number(input.value)))
	on(input, "change", () => setGlobalSpeed(must(SPEEDS[Number(input.value)], "speed").key))

	const stop = onSpeedsChange(() => show(indexOf(globalSpeed())))
	signal.addEventListener("abort", stop, { once: true })
	show(indexOf(globalSpeed()))

	control.append(loadMeter(signal))
	return control
}

/** The global speed as a select, for places too small for the slider. */
export const globalSpeedSelect = (signal: AbortSignal) => {
	const select = html<HTMLSelectElement>`<select
		aria-label="Checking speed for everyone"
		data-size="small"
	></select>`
	const wrap = html`<span class="btr-select btr-speed-global"></span>`
	wrap.append(select)
	select.append(
		...SPEEDS.map(
			(speed) => html<HTMLOptionElement>`<option value="${speed.key}">${speed.label}</option>`,
		),
	)

	on(select, "change", () => {
		const speed = selectValue(select, SPEED_KEYS, null)

		if (speed) {
			setGlobalSpeed(speed)
		}
	})

	const stop = onSpeedsChange(() => (select.value = globalSpeed()))
	signal.addEventListener("abort", stop, { once: true })
	select.value = globalSpeed()

	return wrap
}

/** A select for one person, game or community. Upgrade it to the panel's dropdown after adding it to the page. */
export const ownSpeedSelect = (kind: Watchable, id: number, signal: AbortSignal) => {
	const select = html<HTMLSelectElement>`<select
		class="btr-speed-select"
		data-size="small"
		aria-label="Checking speed"
	></select>`
	const wrap = html`<span class="btr-select btr-speed-own"></span>`
	wrap.append(select)

	const fill = () => {
		const own = ownSpeed(kind, id)
		const options = [
			html<HTMLOptionElement>`<option value="">Default (${speedOf(globalSpeed()).label})</option>`,
			...SPEEDS.map(
				(speed) => html<HTMLOptionElement>`<option value="${speed.key}">${speed.label}</option>`,
			),
		]

		select.replaceChildren(...options)
		select.value = own ?? ""
		wrap.toggleAttribute("data-own", !!own)
	}

	on(select, "change", () => setOwnSpeed(kind, id, selectValue(select, SPEED_KEYS, null)))

	const stop = onSpeedsChange(fill)
	signal.addEventListener("abort", stop, { once: true })
	fill()

	return wrap
}
