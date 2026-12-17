import * as THREE from "three"
import { AvatarPreviewer } from "@/engine/Preview"
import { RBXScene } from "@/engine/Scene"
import { on } from "@/dom/events"
import { closestTo } from "@/dom/query"
import { delay, onceFn } from "@/util"
import type { Framing } from "@/util/standIn"
import { SECOND } from "@/util/time"

interface View {
	fov: number
	rotation: THREE.Euler
	zoom: number
	focus: THREE.Vector3
}

/** A saved outfit, or what a user wears now. */
export interface Look {
	type: "Outfit" | "Player"
	id: number
}

export interface OutfitStage {
	reset(): void
}

const STILL_SIZE = 300
// Roblox's outfit pictures use its 3D thumbnail camera with a 70° field of view.
// It looks from 35° off the front, up and toward the avatar's left.
// It backs off until the sphere around every part's box fits.
const FOV = 70
const TILT = THREE.MathUtils.degToRad(FOV / 2)
const ROTATION = new THREE.Euler(
	Math.asin(Math.sin(TILT) / Math.SQRT2),
	Math.atan2(Math.sin(TILT) / Math.SQRT2, Math.cos(TILT)),
	0,
	"YXZ",
)

const SNUG_MARGIN = 1.1
const HEAD_FOV = 40
const HEAD_HALF = THREE.MathUtils.degToRad(HEAD_FOV / 2)
const HEAD_ROTATION = new THREE.Euler(0.12, 0, 0, "YXZ")
const HEAD_MARGIN = 1.15

// Roblox's thumbnailer fast-forwards every particle effect 240 frames of 1/60 s before its picture.
const PARTICLE_FRAMES = 240

const LOAD_TIMEOUT = 45 * SECOND
// Counted from when the outfit's list came. Deleted items take seconds of retries before they give up.
const STAGE_PATIENCE = 4000
const STILL_PATIENCE = 10 * SECOND
const LAYERED_TIMEOUT = 15 * SECOND
const CONTEXT_RESTORE_WAIT = 3000
const STILL_RENDERER_KEPT = 10 * SECOND
const STILLS_AT_ONCE = 2
const STAGE_KEPT = 30 * SECOND

const PITCH_LIMIT = 1.4
const MIN_ZOOM = 0.3
const MAX_ZOOM = 2.5
const MAX_PAN = 6
const KEY_TURN = Math.PI / 12
const KEY_MOVE = 24
const KEY_ZOOM = 1.2
const WHEEL_ZOOM = 0.0015
const WHEEL_MAX = 200
const LINE_HEIGHT = 33

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

/** Null when the browser gives no WebGL. */
const createPreviewer = (renderer?: THREE.WebGLRenderer, still = false): AvatarPreviewer | null => {
	let preview: AvatarPreviewer

	try {
		preview = new AvatarPreviewer({ defaultAnimationsDisabled: still, renderer, sharesRenderer: still })
	} catch {
		return null
	}

	const { scene } = preview
	scene.cameraControlsEnabled = false
	scene.cameraSlideEnabled = false
	scene.cameraSlide = 0
	return preview
}

const destroy = (preview: AvatarPreviewer) => {
	preview.setEnabled(false)
	preview.avatar.disposeEffects()
	preview.scene.dispose()
}

/**
 * Resolves once the outfit is on and its layered clothing is fitted, or when patience runs out after its list came.
 * Items that fail, such as ones Roblox deleted, are left off.
 */
const loadOutfit = async (preview: AvatarPreviewer, look: Look, patience = LOAD_TIMEOUT) => {
	preview.setOutfit(look.id, look.type)
	preview.setEnabled(true)

	await new Promise<void>((resolve, reject) => {
		const failed = () => {
			if (preview.hasFailedLoads()) {
				finish(new Error("outfit failed to load"))
			}
		}
		const finish = (error?: Error) => {
			clearTimeout(timer)
			preview.off("loadFailed", failed)

			if (error) {
				reject(error)
			} else {
				resolve()
			}
		}
		const done = () => finish()
		const timer = setTimeout(() => finish(new Error("outfit took too long")), LOAD_TIMEOUT)

		preview.on("loadFailed", failed)

		void preview.waitForAppearance().then(done)
		void Promise.all([preview.waitForOutfit(), preview.avatar.baseLoadedPromise])
			.then(() => delay(patience))
			.then(done)
	})

	// The fitting request starts on the frame after everything loaded.
	await nextFrame()
	await nextFrame()
	const until = performance.now() + Math.min(LAYERED_TIMEOUT, patience)

	while (preview.avatar.layeredCurrentRequest && performance.now() < until) {
		await nextFrame()
	}
}

/** Frames the still avatar like Roblox's 3D thumbnail. Snug fits its height instead, like Roblox's 3D view. */
const frameAvatar = (preview: AvatarPreviewer, snug = false): View => {
	const { avatar, scene } = preview
	const wasDisabled = !!avatar.animationsDisabled
	avatar.animationsDisabled = true
	scene.update()
	avatar.animationsDisabled = wasDisabled

	const box = avatar.expandByPartBoxes(new THREE.Box3(), { layered: !snug })

	if (box.isEmpty()) {
		return { fov: FOV, rotation: ROTATION.clone(), zoom: 10, focus: new THREE.Vector3(0, 3, 0) }
	}

	const aspect = scene.camera.aspect || 1
	const size = box.getSize(new THREE.Vector3())
	const half = Math.min(TILT, Math.atan(Math.tan(TILT) * aspect))
	const depth = Math.max(size.x, size.z) / 2
	const zoom = snug
		? Math.max(size.y / 2 / Math.tan(TILT), depth / (Math.tan(TILT) * aspect)) * SNUG_MARGIN + depth
		: size.length() / 2 / Math.sin(half)
	return { fov: FOV, rotation: ROTATION.clone(), zoom, focus: box.getCenter(new THREE.Vector3()) }
}

/** Matches Roblox's headshot, with the head face on from a little above and filling most of the picture. */
const frameHead = (preview: AvatarPreviewer): View => {
	const { avatar, scene } = preview
	const wasDisabled = !!avatar.animationsDisabled
	avatar.animationsDisabled = true
	scene.update()
	avatar.animationsDisabled = wasDisabled

	const box = avatar.expandByPartBoxes(new THREE.Box3(), {
		only: (name, accessory) => name === "Head" && !accessory,
	})

	if (box.isEmpty()) {
		return frameAvatar(preview)
	}

	const zoom = ((box.getSize(new THREE.Vector3()).length() / 2) * HEAD_MARGIN) / Math.sin(HEAD_HALF)
	return { fov: HEAD_FOV, rotation: HEAD_ROTATION.clone(), zoom, focus: box.getCenter(new THREE.Vector3()) }
}

// Hides the stand and the ground's shadow. Roblox's pictures show the avatar alone with no floor cutting off what hangs below it.
const hideFloor = (preview: AvatarPreviewer) => {
	for (const child of preview.scene.scene.children) {
		if (child instanceof THREE.Mesh) {
			child.visible = false
		}
	}
}

const applyView = (preview: AvatarPreviewer, view: View) => {
	const { scene } = preview
	scene.camera.fov = view.fov
	scene.camera.updateProjectionMatrix()
	scene.cameraRotation.copy(view.rotation)
	scene.cameraFocus.copy(view.focus)
	scene.cameraOffset.set(0, 0, 0)
	scene.cameraZoom = view.zoom
}

const stills = new Map<string, Promise<string | null>>()

// Shared by all stills, since a new context and its shaders take longer than the picture itself.
let stillRenderer: THREE.WebGLRenderer | null = null
let stillsDrawing = 0
let freeTimer: ReturnType<typeof setTimeout> | undefined
const keptPrograms = new WeakSet<THREE.WebGLProgram>()

const getStillRenderer = () => {
	if (!stillRenderer || stillRenderer.getContext().isContextLost()) {
		stillRenderer?.dispose()
		stillRenderer = RBXScene.createRenderer()
		stillRenderer.setSize(STILL_SIZE, STILL_SIZE, false)
	}

	return stillRenderer
}

/** three drops a program along with the last material using it, and the next still needs the same ones. */
const keepPrograms = (renderer: THREE.WebGLRenderer) => {
	for (const program of renderer.info.programs ?? []) {
		if (!keptPrograms.has(program)) {
			keptPrograms.add(program)
			program.usedTimes++
		}
	}
}

interface StillOrder {
	look: Look
	framing: Framing
	size: number
}

let freeSlots = STILLS_AT_ONCE
const waitingForSlot: (() => void)[] = []

const takeSlot = async () => {
	if (freeSlots > 0) {
		freeSlots--
		return
	}

	await new Promise<void>((resolve) => waitingForSlot.push(resolve))
}

const releaseSlot = () => {
	const next = waitingForSlot.shift()

	if (next) {
		next()
	} else {
		freeSlots++
	}
}

const encodeStill = (canvas: HTMLCanvasElement) =>
	new Promise<string | null>((resolve) => {
		canvas.toBlob(
			(blob) => {
				if (!blob) {
					resolve(null)
					return
				}

				const reader = new FileReader()
				reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null)
				reader.onerror = () => resolve(null)
				reader.readAsDataURL(blob)
			},
			"image/webp",
			0.92,
		)
	})

const drawStill = async (order: StillOrder): Promise<string | null> => {
	clearTimeout(freeTimer)
	stillsDrawing++
	await takeSlot()

	try {
		return await drawWith(getStillRenderer(), order)
	} catch {
		return null
	} finally {
		releaseSlot()

		if (!--stillsDrawing) {
			freeTimer = setTimeout(() => {
				stillRenderer?.dispose()
				stillRenderer?.forceContextLoss()
				stillRenderer = null
			}, STILL_RENDERER_KEPT)
		}
	}
}

const drawWith = async (
	renderer: THREE.WebGLRenderer,
	{ look, framing, size }: StillOrder,
): Promise<string | null> => {
	const preview = createPreviewer(renderer, true)

	if (!preview) {
		return null
	}

	const { scene } = preview
	preview.avatar.thumbnailPosing = true

	// Off the page, the canvas keeps its size instead of following its parent's.
	scene.canvas.remove()
	scene.camera.aspect = 1
	scene.camera.updateProjectionMatrix()

	hideFloor(preview)

	try {
		await loadOutfit(preview, look, STILL_PATIENCE)
		scene.stop()
		// Roblox fits a person's avatar picture to the avatar, and an outfit's picture to the sphere around it.
		applyView(
			preview,
			framing === "head" ? frameHead(preview) : frameAvatar(preview, look.type === "Player"),
		)
		preview.avatar.fastForwardEffects(PARTICLE_FRAMES)
		scene.update()
		// The first one may be gone by now.
		scene.renderer = getStillRenderer()
		// Compiled in the background, as the first render would wait on its shaders.
		await scene.renderer.compileAsync(scene.scene, scene.camera)
		scene.renderer = getStillRenderer()
		// Sized in the same task as the render, as other stills share the renderer.
		scene.renderer.setSize(size, size, false)
		scene.render()
		keepPrograms(scene.renderer)
		// toBlob copies the canvas synchronously, before the drawing buffer is cleared.
		return await encodeStill(scene.renderer.domElement)
	} finally {
		destroy(preview)
	}
}

/** A picture of the look from our own renderer as a data URL. Null if it couldn't be made. */
export const renderStill = (
	look: Look,
	framing: Framing = "body",
	size = STILL_SIZE,
): Promise<string | null> => {
	const key = `${look.type}:${look.id}:${framing}:${size}`
	let still = stills.get(key)

	if (!still) {
		still = drawStill({ look, framing, size })
		stills.set(key, still)
		void still.then((url) => url || stills.delete(key))
	}

	return still
}

export const renderOutfitStill = (outfitId: number): Promise<string | null> =>
	renderStill({ type: "Outfit", id: outfitId })

const controlStage = (preview: AvatarPreviewer, stage: HTMLElement, home: View, signal: AbortSignal) => {
	const { scene } = preview
	const pointers = new Map<number, { x: number; y: number }>()
	const right = new THREE.Vector3()
	const up = new THREE.Vector3()
	let moving = false

	const turn = (yaw: number, pitch: number) => {
		scene.cameraRotation.y -= yaw
		scene.cameraRotation.x = THREE.MathUtils.clamp(
			scene.cameraRotation.x + pitch,
			-PITCH_LIMIT,
			PITCH_LIMIT,
		)
	}

	const turnBy = (dx: number, dy: number) =>
		turn(
			(2 * Math.PI * dx) / Math.max(1, stage.clientWidth),
			(2 * Math.PI * dy) / Math.max(1, stage.clientHeight),
		)

	const moveBy = (dx: number, dy: number) => {
		const tan = Math.tan(THREE.MathUtils.degToRad(scene.camera.fov / 2))
		const perPixel = (2 * scene.cameraZoom * tan) / Math.max(1, stage.clientHeight)

		right.setFromMatrixColumn(scene.camera.matrixWorld, 0)
		up.setFromMatrixColumn(scene.camera.matrixWorld, 1)
		scene.cameraOffset
			.addScaledVector(right, -dx * perPixel)
			.addScaledVector(up, dy * perPixel)
			.clampLength(0, MAX_PAN)
	}

	const zoomBy = (factor: number) => {
		scene.cameraZoom = THREE.MathUtils.clamp(
			scene.cameraZoom * factor,
			home.zoom * MIN_ZOOM,
			home.zoom * MAX_ZOOM,
		)
	}

	const middle = () => {
		const all = Array.from(pointers.values())
		const [a, b] = all

		return {
			x: all.reduce((sum, p) => sum + p.x, 0) / all.length,
			y: all.reduce((sum, p) => sum + p.y, 0) / all.length,
			spread: a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0,
		}
	}

	const release = (ev: PointerEvent) => {
		pointers.delete(ev.pointerId)
	}

	on(
		stage,
		"pointerdown",
		(ev) => {
			if (ev.button > 2 || closestTo(ev.target, "button")) {
				return
			}

			stage.setPointerCapture(ev.pointerId)
			pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
			moving = ev.button !== 0 || ev.shiftKey
			stage.focus({ preventScroll: true })
			ev.preventDefault()
		},
		{ signal },
	)

	on(
		stage,
		"pointermove",
		(ev) => {
			const last = pointers.get(ev.pointerId)

			if (!last) {
				return
			}

			if (pointers.size > 1) {
				const before = middle()
				last.x = ev.clientX
				last.y = ev.clientY
				const after = middle()

				if (after.spread > 0) {
					zoomBy(before.spread / after.spread)
				}

				moveBy(after.x - before.x, after.y - before.y)
				return
			}

			const dx = ev.clientX - last.x
			const dy = ev.clientY - last.y
			last.x = ev.clientX
			last.y = ev.clientY

			if (moving) {
				moveBy(dx, dy)
			} else {
				turnBy(dx, dy)
			}
		},
		{ signal },
	)

	on(stage, "pointerup", release, { signal })
	on(stage, "pointercancel", release, { signal })
	on(stage, "lostpointercapture", release, { signal })
	on(stage, "contextmenu", (ev) => ev.preventDefault(), { signal })

	on(
		stage,
		"wheel",
		(ev) => {
			const pixels =
				ev.deltaMode === WheelEvent.DOM_DELTA_LINE
					? ev.deltaY * LINE_HEIGHT
					: ev.deltaMode === WheelEvent.DOM_DELTA_PAGE
						? ev.deltaY * stage.clientHeight
						: ev.deltaY

			zoomBy(Math.exp(THREE.MathUtils.clamp(pixels, -WHEEL_MAX, WHEEL_MAX) * WHEEL_ZOOM))
			ev.preventDefault()
		},
		{ signal, passive: false },
	)

	const reset = () => applyView(preview, home)

	// Shift moves instead of turning, as a right drag does.
	const keys: Record<string, (shift: boolean) => void> = {
		ArrowLeft: (shift) => (shift ? moveBy(-KEY_MOVE, 0) : turn(-KEY_TURN, 0)),
		ArrowRight: (shift) => (shift ? moveBy(KEY_MOVE, 0) : turn(KEY_TURN, 0)),
		ArrowUp: (shift) => (shift ? moveBy(0, -KEY_MOVE) : turn(0, -KEY_TURN)),
		ArrowDown: (shift) => (shift ? moveBy(0, KEY_MOVE) : turn(0, KEY_TURN)),
		"+": () => zoomBy(1 / KEY_ZOOM),
		"=": () => zoomBy(1 / KEY_ZOOM),
		"-": () => zoomBy(KEY_ZOOM),
		_: () => zoomBy(KEY_ZOOM),
		"0": reset,
		Home: reset,
	}

	on(
		stage,
		"keydown",
		(ev) => {
			const run = keys[ev.key]

			if (!run || ev.target !== stage || ev.altKey || ev.ctrlKey || ev.metaKey) {
				return
			}

			run(ev.shiftKey)
			ev.preventDefault()
		},
		{ signal },
	)

	return reset
}

// Kept between stages, as every new context compiles its shaders again.
let idleRenderer: THREE.WebGLRenderer | null = null
let idleTimer: ReturnType<typeof setTimeout> | undefined

const freeIdleRenderer = () => {
	idleRenderer?.dispose()
	idleRenderer?.forceContextLoss()
	idleRenderer = null
}

const takeIdleRenderer = () => {
	clearTimeout(idleTimer)

	if (idleRenderer?.getContext().isContextLost()) {
		freeIdleRenderer()
	}

	const renderer = idleRenderer
	idleRenderer = null
	return renderer ?? undefined
}

const retireStage = (preview: AvatarPreviewer) => {
	const { scene } = preview
	const { renderer } = scene
	const keep = !idleRenderer && !scene.contextLost

	if (keep) {
		keepPrograms(renderer)
	}

	preview.setEnabled(false)
	preview.avatar.disposeEffects()
	scene.dispose(keep)

	if (keep) {
		renderer.clippingPlanes.length = 0
		idleRenderer = renderer
		idleTimer = setTimeout(freeIdleRenderer, STAGE_KEPT)
	}
}

const nextDrawn = (preview: AvatarPreviewer) =>
	new Promise<void>((resolve) => preview.scene.once("drawn", () => resolve()))

interface BuiltStage {
	look: Look
	preview: AvatarPreviewer
	loaded: Promise<void>
}

const buildStage = (look: Look): BuiltStage | null => {
	const preview = createPreviewer(takeIdleRenderer())
	return preview && { look, preview, loaded: loadOutfit(preview, look, STAGE_PATIENCE) }
}

let prepared: BuiltStage | null = null
let preparedTimer: ReturnType<typeof setTimeout> | undefined

const takePrepared = () => {
	const stage = prepared
	prepared = null
	clearTimeout(preparedTimer)
	return stage
}

const dropPrepared = () => {
	const stage = takePrepared()

	if (stage) {
		retireStage(stage.preview)
	}
}

const isLook = (a: Look, b: Look) => a.type === b.type && a.id === b.id

/** Builds and draws the look off the page, for a showOutfitStage soon after. Only the last one is kept. */
export const prepareStage = async (look: Look): Promise<void> => {
	if (prepared && isLook(prepared.look, look)) {
		return
	}

	dropPrepared()
	const stage = (prepared = buildStage(look))

	if (!stage) {
		return
	}

	preparedTimer = setTimeout(dropPrepared, STAGE_KEPT)

	try {
		await stage.loaded

		if (prepared === stage) {
			applyView(stage.preview, frameAvatar(stage.preview))
			await nextDrawn(stage.preview)
		}

		if (prepared === stage) {
			stage.preview.scene.stop()
		}
	} catch {
		if (prepared === stage) {
			dropPrepared()
		}
	}
}

/**
 * Builds the outfit in 3D inside stage to turn, zoom and move. Null if it can't show.
 * Aborting the signal frees its WebGL context. onLost runs if the browser takes the context for good.
 */
export const showOutfitStage = async (
	stage: HTMLElement,
	look: Look,
	signal: AbortSignal,
	onLost: () => void,
	/** Like Roblox's own 3D view, with no floor and the avatar filling the view. */
	{ bare = false }: { bare?: boolean } = {},
): Promise<OutfitStage | null> => {
	if (signal.aborted) {
		return null
	}

	if (bare || !prepared || !isLook(prepared.look, look) || prepared.preview.scene.contextLost) {
		dropPrepared()
	}

	const built = takePrepared() ?? buildStage(look)

	if (!built) {
		return null
	}

	const { preview, loaded } = built

	if (bare) {
		hideFloor(preview)
	}

	const free = onceFn(() => retireStage(preview))
	signal.addEventListener("abort", free, { once: true })
	stage.prepend(preview.container)

	try {
		await loaded
	} catch {
		free()
		preview.container.remove()
		return null
	}

	if (signal.aborted) {
		return null
	}

	const home = frameAvatar(preview, bare)
	applyView(preview, home)
	preview.scene.start()
	await nextDrawn(preview)

	if (signal.aborted) {
		return null
	}

	const reset = controlStage(preview, stage, home, signal)

	// Out of view below the items, it stops drawing.
	const observer = new IntersectionObserver((entries) => {
		if (entries[entries.length - 1]?.isIntersecting) {
			preview.scene.start()
		} else {
			preview.scene.stop()
		}
	})
	observer.observe(stage)
	signal.addEventListener("abort", () => observer.disconnect(), { once: true })

	preview.scene.on("contextLost", () => {
		setTimeout(() => {
			if (preview.scene.contextLost && !signal.aborted) {
				onLost()
			}
		}, CONTEXT_RESTORE_WAIT)
	})

	return { reset }
}
