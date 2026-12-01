import * as THREE from "three"
import { AvatarPreviewer } from "@/engine/Preview"
import { AssetType } from "@/engine/Constants"
import { on } from "@/dom/events"
import { delay, onceFn } from "@/util"

interface View {
	fov: number
	rotation: THREE.Euler
	zoom: number
	focus: THREE.Vector3
}

export interface OutfitStage {
	reset(): void
}

// Roblox's outfit pictures look down at the avatar from above, turned a little to its right.
const THUMB_ROTATION = new THREE.Euler(0.44, 0.5, 0, "YXZ")
const FOV = 60
const STILL_SIZE = 300
// Fitted to Roblox's outfit pictures: the avatar fills about two thirds of the height, a little above the middle.
const FRAME_MARGIN = 1.12
// How far below the avatar's centre the camera aims, as a share of the view's height.
const FRAME_DROP = 0.016
// How far past the body, as a share of its height, accessories still count toward the framing.
const ACCESSORY_REACH = 0.25
// Holding gear, Roblox uses its 3D thumbnail's camera: 70°, 35° off the front toward up and the avatar's left, backed off until the sphere around every part's box fits.
const GEAR_FOV = 70
const GEAR_TILT = THREE.MathUtils.degToRad(GEAR_FOV / 2)
const GEAR_ROTATION = new THREE.Euler(
	Math.asin(Math.sin(GEAR_TILT) / Math.SQRT2),
	Math.atan2(Math.sin(GEAR_TILT) / Math.SQRT2, Math.cos(GEAR_TILT)),
	0,
	"YXZ",
)

const LOAD_TIMEOUT = 45e3
// Counted from when the outfit's list came: deleted items take seconds of retries to give up.
const STAGE_PATIENCE = 4000
const STILL_PATIENCE = 10e3
const LAYERED_TIMEOUT = 15e3
const CONTEXT_RESTORE_WAIT = 3000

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

/** null when the browser gives no WebGL. */
const createPreviewer = (still: boolean): AvatarPreviewer | null => {
	let preview: AvatarPreviewer

	try {
		preview = new AvatarPreviewer({ defaultAnimationsDisabled: still })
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
 * Resolves once the outfit is on and its layered clothing fitted, or patience after its list came.
 * Items that fail, such as ones Roblox deleted, are left off.
 */
const loadOutfit = async (preview: AvatarPreviewer, outfitId: number, patience = LOAD_TIMEOUT) => {
	preview.setOutfit(outfitId, "Outfit")
	preview.setEnabled(true)

	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("outfit took too long")), LOAD_TIMEOUT)
		const done = () => {
			clearTimeout(timer)
			resolve()
		}

		preview.on("loadFailed", () => {
			if (preview.hasFailedLoads()) {
				reject(new Error("outfit failed to load"))
			}
		})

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

const point = new THREE.Vector3()

/** Measured like the hover preview's box: skinned vertices where skinned. */
const expandByMesh = (box: THREE.Box3, object: THREE.Object3D) => {
	const position = object instanceof THREE.Mesh ? object.geometry.getAttribute("position") : null

	if (!position) {
		return
	}

	// Rigid parts are SkinnedMesh with no skinning attributes, which applyBoneTransform reads.
	const skinned = object instanceof THREE.SkinnedMesh && !!object.geometry.getAttribute("skinIndex")

	for (let i = 0; i < position.count; i++) {
		point.fromBufferAttribute(position, i)

		if (skinned) {
			object.applyBoneTransform(i, point)
		}

		box.expandByPoint(point.applyMatrix4(object.matrixWorld))
	}
}

/**
 * The avatar standing still; like Roblox's pictures, big accessories such as wings may go past it,
 * unless it holds gear, when every part's box counts.
 */
const restingBox = (preview: AvatarPreviewer): { box: THREE.Box3; holding: boolean } => {
	const { avatar, scene } = preview
	const wasDisabled = !!avatar.animationsDisabled
	avatar.animationsDisabled = true
	scene.update()
	avatar.animationsDisabled = wasDisabled
	avatar.root.updateWorldMatrix(true, true)

	const holding = avatar.accessories.some(
		(acc) => acc.asset.assetTypeId === AssetType.Gear && acc.obj.visible,
	)

	if (holding) {
		return { box: avatar.expandByPartBoxes(new THREE.Box3()), holding }
	}

	const body = new THREE.Box3()
	const all = new THREE.Box3()

	for (const part of Object.values(avatar.parts)) {
		if (part.visible) {
			expandByMesh(body, part)
		}
	}

	avatar.root.traverseVisible((object) => expandByMesh(all, object))

	if (body.isEmpty()) {
		return { box: all, holding }
	}

	const reach = body.getSize(point).y * ACCESSORY_REACH
	return { box: all.intersect(body.expandByScalar(reach)), holding }
}

/** The whole avatar in view from this angle, framed as Roblox's outfit pictures frame it. */
const frameAvatar = (preview: AvatarPreviewer): View => {
	const { box, holding } = restingBox(preview)
	const { camera } = preview.scene

	if (box.isEmpty()) {
		return { fov: FOV, rotation: THUMB_ROTATION.clone(), zoom: 10, focus: new THREE.Vector3(0, 3, 0) }
	}

	const size = box.getSize(new THREE.Vector3())
	const focus = box.getCenter(new THREE.Vector3())

	if (holding) {
		const half = Math.min(GEAR_TILT, Math.atan(Math.tan(GEAR_TILT) * (camera.aspect || 1)))
		const zoom = size.length() / 2 / Math.sin(half)
		return { fov: GEAR_FOV, rotation: GEAR_ROTATION.clone(), zoom, focus }
	}

	const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
	const width = Math.max(size.x, size.z)
	const fit = Math.max(size.y / 2 / tan, width / 2 / (tan * (camera.aspect || 1)))
	const zoom = fit * FRAME_MARGIN + width / 2
	focus.y -= FRAME_DROP * 2 * zoom * tan

	return { fov: FOV, rotation: THUMB_ROTATION.clone(), zoom, focus }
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

const stills = new Map<number, Promise<string | null>>()

const drawStill = async (outfitId: number): Promise<string | null> => {
	const preview = createPreviewer(true)

	if (!preview) {
		return null
	}

	const { scene } = preview

	// Off the page, the canvas keeps this size instead of following its parent's.
	scene.canvas.remove()
	scene.renderer.setSize(STILL_SIZE, STILL_SIZE, false)
	scene.camera.aspect = 1
	scene.camera.updateProjectionMatrix()

	// The stand and the ground's shadow; Roblox's pictures are the avatar alone.
	for (const child of scene.scene.children) {
		if (child instanceof THREE.Mesh) {
			child.visible = false
		}
	}

	try {
		await loadOutfit(preview, outfitId, STILL_PATIENCE)
		scene.stop()
		applyView(preview, frameAvatar(preview))
		scene.update()
		scene.render()
		// Read in the same task as the render, before the drawing buffer is cleared.
		return scene.canvas.toDataURL("image/webp", 0.92)
	} catch {
		return null
	} finally {
		destroy(preview)
	}
}

/** A picture of the outfit made by our own renderer, as a data url; null if it couldn't be made. */
export const renderOutfitStill = (outfitId: number): Promise<string | null> => {
	let still = stills.get(outfitId)

	if (!still) {
		still = drawStill(outfitId)
		stills.set(outfitId, still)
		void still.then((url) => url || stills.delete(outfitId))
	}

	return still
}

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
			if (ev.button > 2 || (ev.target as Element).closest("button")) {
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

/**
 * Builds the outfit in 3D inside stage, to turn, zoom and move. null if it can't show; aborting the
 * signal frees its WebGL context, and onLost runs if the browser takes the context for good.
 */
export const showOutfitStage = async (
	stage: HTMLElement,
	outfitId: number,
	signal: AbortSignal,
	onLost: () => void,
): Promise<OutfitStage | null> => {
	const preview = signal.aborted ? null : createPreviewer(false)

	if (!preview) {
		return null
	}

	const free = onceFn(() => destroy(preview))
	signal.addEventListener("abort", free, { once: true })
	stage.prepend(preview.container)

	try {
		await loadOutfit(preview, outfitId, STAGE_PATIENCE)
	} catch {
		free()
		preview.container.remove()
		return null
	}

	if (signal.aborted) {
		return null
	}

	const home = frameAvatar(preview)
	applyView(preview, home)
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
