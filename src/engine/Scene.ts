import * as THREE from "three"
import { RBXAvatar } from "@/engine/Avatar/Avatar"
import { EventEmitter } from "@/engine/EventEmitter"
import { IS_DEV_MODE } from "@/platform/env"
import { getUnknown } from "@/util/unknown"
import { isMesh } from "@/engine/meshes"
import { isHeldBack, untilIdle } from "@/engine/pace"
import { withoutAmbientReflection } from "@/engine/ambientReflection"

THREE.ShaderChunk.lights_pars_begin = withoutAmbientReflection(THREE.ShaderChunk.lights_pars_begin)

/** three r155+ uses physical light units. PI is three's documented compensation. */
const LIGHT_COMPENSATION = Math.PI

const MAX_PIXEL_RATIO = 2

/** Drawn at this size until it is on the page, which is the item page's size. */
const WARM_UP_SIZE = 420

/** The longest a frame waits for shaders, in ms. */
const COMPILE_PATIENCE = 1500

type Avatar = InstanceType<typeof RBXAvatar.Avatar>

export const RBXScene = (() => {
	const createRenderer = () => {
		const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })

		// Checking shaders as they compile stalls the first frames.
		renderer.debug.checkShaderErrors = IS_DEV_MODE
		renderer.setClearAlpha(0)
		renderer.shadowMap.enabled = true
		// PCFSoftShadowMap is deprecated and silently becomes PCFShadowMap, which aliases.
		renderer.shadowMap.type = THREE.VSMShadowMap

		renderer.domElement.style.cssText = `
			user-select: none !important;
			-moz-user-select: none !important;
			position: absolute !important;
			left: 0 !important;
			right: 0 !important;
			top: 0 !important;
			bottom: 0 !important;
			width: 100% !important;
			height: 100% !important;`

		return renderer
	}

	// declare, as ES2022 fields would emit and reset what the constructors set.
	class Scene extends EventEmitter {
		declare _prevRes: { width: number; height: number }
		declare sizedParent: HTMLElement | null
		declare sizeObserver: ResizeObserver
		declare sizeDirty: boolean
		declare pixelRatio: number
		declare cameraControlsEnabled: boolean
		declare cameraMinZoom: number
		declare cameraMaxZoom: number
		declare cameraZoom: number
		declare cameraSlide: number
		declare cameraSlideEnabled: boolean
		declare cameraFocus: THREE.Vector3
		declare cameraOffset: THREE.Vector3
		declare cameraRotation: THREE.Euler
		declare cameraDir: THREE.Vector3
		declare prevDragEvent: MouseEvent | null
		declare isDragging: boolean
		declare dragButton?: number | null
		declare renderer: THREE.WebGLRenderer
		declare canvas: HTMLCanvasElement
		declare scene: THREE.Scene
		declare camera: THREE.PerspectiveCamera
		/** Camera controls, aborted as the canvas is swapped or the scene removed. */
		declare canvasEvents: AbortController
		declare windowEvents: AbortController
		declare contextLost: boolean
		declare contextEvents: AbortController
		/** Given a renderer other scenes draw with too, it only draws when asked. */
		declare sharesRenderer: boolean
		declare started?: boolean
		declare _afId?: number
		/** The version each material's shader was last compiled for. */
		declare shadersOf: WeakMap<THREE.Material, number>
		declare compiling: Promise<void> | null
		declare drawnAt?: number
		declare idleStep?: Promise<void>
		/** Only an AvatarScene has one. */
		declare avatar?: Avatar

		constructor(renderer?: THREE.WebGLRenderer, shared = false) {
			super()
			this._prevRes = { width: -1, height: -1 }
			this.sizedParent = null
			this.sizeDirty = true
			this.pixelRatio = 1
			this.sizeObserver = new ResizeObserver(() => {
				this.sizeDirty = true
			})
			this.cameraControlsEnabled = true

			this.cameraMinZoom = 1.5
			this.cameraMaxZoom = 25
			this.cameraZoom = 10
			this.cameraSlide = 0
			this.cameraSlideEnabled = true
			this.cameraFocus = new THREE.Vector3(0, 4, 0)
			this.cameraOffset = new THREE.Vector3(0, 0, 0)
			this.cameraRotation = new THREE.Euler(0.05, 0, 0, "YXZ")
			this.cameraDir = new THREE.Vector3(0, 0, 1)
			this.prevDragEvent = null
			this.isDragging = false

			this.shadersOf = new WeakMap()
			this.compiling = null
			this.sharesRenderer = shared
			this.renderer = renderer ?? createRenderer()
			const canvas = (this.canvas = this.renderer.domElement)

			const scene = (this.scene = new THREE.Scene())
			this.camera = new THREE.PerspectiveCamera(60, canvas.clientWidth / canvas.clientHeight, 0.1, 100)

			// Measured off Roblox's thumbnails: unlit sides get 0.4 of the albedo and lit tops 0.74.
			const ambientLight = new THREE.AmbientLight(0xffffff, 0.4 * LIGHT_COMPENSATION)
			scene.add(ambientLight)

			const sunLight = new THREE.DirectionalLight(0xffffff, 0.41 * LIGHT_COMPENSATION)
			sunLight.position.set(-0.474891931, 0.822536945, 0.312906593).multiplyScalar(15)
			sunLight.castShadow = true
			// Over a 16 unit shadow camera, less blurs the silhouette and 2048 looks the same.
			sunLight.shadow.mapSize.width = 1024
			sunLight.shadow.mapSize.height = 1024
			sunLight.shadow.radius = 2
			// VSM renders receivers into the depth map too, so the ground gets acne without this.
			sunLight.shadow.normalBias = 0.05
			sunLight.shadow.camera.left = -8
			sunLight.shadow.camera.right = 8
			sunLight.shadow.camera.bottom = -8
			sunLight.shadow.camera.top = 8
			sunLight.shadow.camera.near = 1
			sunLight.shadow.camera.far = 22
			scene.add(sunLight)

			const light2 = new THREE.DirectionalLight(0xffffff, 0.06 * LIGHT_COMPENSATION)
			light2.position.copy(sunLight.position).negate()
			light2.castShadow = false
			scene.add(light2)

			this.canvasEvents = new AbortController()
			this.listenCanvas(canvas)

			this.windowEvents = new AbortController()
			this.listenWindow()

			this.contextLost = false
			this.contextEvents = new AbortController()
			this.watchContext(canvas)
		}

		listenCanvas(canvas: HTMLCanvasElement) {
			const { signal } = this.canvasEvents

			canvas.addEventListener(
				"mousedown",
				(event) => {
					if (!this.cameraControlsEnabled) {
						return
					}

					if (!this.isDragging && event.button >= 0 && event.button <= 2) {
						this.prevDragEvent = event
						this.isDragging = true
						this.dragButton = event.button
					}

					if (document.activeElement instanceof HTMLElement) {
						document.activeElement.blur()
					}

					event.preventDefault()
				},
				{ signal },
			)

			canvas.addEventListener(
				"contextmenu",
				(event) => {
					if (!this.cameraControlsEnabled) {
						return
					}
					event.preventDefault()
				},
				{ signal },
			)

			canvas.addEventListener(
				"wheel",
				(event) => {
					if (!this.cameraControlsEnabled) {
						return
					}

					const deltaY = event.deltaY

					if (deltaY > 0) {
						this.cameraZoom = Math.min(this.cameraMaxZoom, this.cameraZoom + 1)
					} else if (deltaY < 0) {
						this.cameraZoom = Math.max(this.cameraMinZoom, this.cameraZoom - 1)
					}

					event.preventDefault()
				},
				{ signal },
			)
		}

		listenWindow() {
			const { signal } = this.windowEvents

			window.addEventListener(
				"mousemove",
				(event) => {
					if (!this.cameraControlsEnabled) {
						return
					}

					const prev = this.prevDragEvent
					if (!this.isDragging || !prev) {
						return
					}
					const moveX = event.clientX - prev.clientX
					const moveY = event.clientY - prev.clientY
					this.prevDragEvent = event

					if (this.dragButton === 1) {
						this.cameraSlide += (this.cameraZoom * moveY) / this.canvas.clientHeight
					} else {
						const rotX = this.cameraRotation.x + (2 * Math.PI * moveY) / this.canvas.clientHeight
						this.cameraRotation.x = Math.max(-1.4, Math.min(1.4, rotX))
						this.cameraRotation.y -= (2 * Math.PI * moveX) / this.canvas.clientWidth
					}
				},
				{ signal },
			)

			window.addEventListener(
				"mouseup",
				(event) => {
					if (this.isDragging && event.button === this.dragButton) {
						this.isDragging = false
					}
				},
				{ signal },
			)

			window.addEventListener(
				"contextmenu",
				(event) => {
					if (!this.cameraControlsEnabled) {
						return
					}

					if (event.button === 2 && event.button === this.dragButton) {
						this.dragButton = null
						event.preventDefault()
					}
				},
				{ signal },
			)
		}

		// three skips drawing while the context is gone and uploads everything again once it is back.
		watchContext(canvas: HTMLCanvasElement) {
			const { signal } = this.contextEvents

			canvas.addEventListener(
				"webglcontextlost",
				() => {
					if (canvas === this.canvas) {
						this.contextLost = true
						this.trigger("contextLost")
					}
				},
				{ signal },
			)
			canvas.addEventListener(
				"webglcontextrestored",
				() => {
					if (canvas === this.canvas) {
						this.contextLost = false
						this.shadersOf = new WeakMap()
						this.trigger("contextRestored")
					}
				},
				{ signal },
			)
		}

		/** A fresh context for one the browser won't give back, as when a page holds too many. */
		rebuildRenderer() {
			const old = this.renderer
			const renderer = createRenderer()
			const canvas = renderer.domElement
			renderer.clippingPlanes.push(...old.clippingPlanes)

			this.canvasEvents.abort()
			this.canvasEvents = new AbortController()
			this.listenCanvas(canvas)

			this.canvas.replaceWith(canvas)
			this.canvas = canvas
			this.renderer = renderer
			this.watchContext(canvas)
			this._prevRes = { width: -1, height: -1 }
			this.sizeDirty = true
			old.dispose()

			this.contextLost = false
			this.shadersOf = new WeakMap()
			this.compiling = null
			this.trigger("contextRestored")
		}

		updateSize() {
			const parent = this.canvas.parentElement

			if (parent !== this.sizedParent) {
				this.sizeObserver.disconnect()

				if (parent) {
					this.sizeObserver.observe(parent, { box: "border-box" })
				}

				this.sizedParent = parent
				this.sizeDirty = true
			}

			const pixelRatio = this.sharesRenderer
				? 1
				: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)

			if (pixelRatio !== this.pixelRatio) {
				this.pixelRatio = pixelRatio
				this.sizeDirty = true
			}

			if (!parent || !this.sizeDirty) {
				return
			}

			this.sizeDirty = false
			const width = parent.isConnected ? parent.clientWidth : WARM_UP_SIZE
			const height = parent.isConnected ? parent.clientHeight : WARM_UP_SIZE
			const res = this._prevRes

			if (
				width !== res.width ||
				height !== res.height ||
				this.renderer.getPixelRatio() !== pixelRatio
			) {
				res.width = width
				res.height = height

				this.renderer.setPixelRatio(pixelRatio)
				this.renderer.setSize(width, height, false)
				this.camera.aspect = height === 0 ? 0 : width / height
				this.camera.updateProjectionMatrix()
			}
		}

		update() {
			this.updateSize()

			this.cameraDir.set(0, 0, 1).applyEuler(this.cameraRotation)

			if (this.cameraSlideEnabled) {
				let minSlide = 1
				let maxSlide = 6.5

				const avatar = this.avatar
				const lowerTorso = avatar?.joints["LowerTorso"]
				const head = avatar?.joints["Head"]
				const rootPart = avatar?.parts["HumanoidRootPart"]

				if (avatar?.playerType === "R15" && lowerTorso && head && rootPart) {
					maxSlide =
						avatar.hipHeight +
						rootPart.rbxSize[1] / 2 +
						lowerTorso.bakedC0.elements[13] +
						lowerTorso.bakedC1Inverse.elements[13] +
						head.bakedC0.elements[13] +
						head.bakedC1Inverse.elements[13] +
						1
				}

				minSlide -= this.cameraFocus.y + this.cameraOffset.y
				maxSlide -= this.cameraFocus.y + this.cameraOffset.y

				this.cameraSlide = Math.max(minSlide, Math.min(maxSlide, this.cameraSlide))
			}

			const focus = this.cameraFocus.clone()
			focus.add(this.cameraOffset)
			focus.y += this.cameraSlide

			this.camera.position.copy(focus).addScaledVector(this.cameraDir, -this.cameraZoom)
			this.camera.lookAt(focus)

			const groundDiff = 0.2 - this.camera.position.y
			if (this.cameraDir.y > 0 && groundDiff > 0) {
				this.camera.position.addScaledVector(this.cameraDir, groundDiff / this.cameraDir.y)
			}
		}

		render() {
			this.renderer.render(this.scene, this.camera)
		}

		hasNewShaders() {
			let found = false

			this.scene.traverseVisible((obj) => {
				const material = isMesh(obj) ? obj.material : null

				if (material instanceof THREE.Material && this.shadersOf.get(material) !== material.version) {
					this.shadersOf.set(material, material.version)
					found = true
				}
			})

			return found
		}

		/** Keeps the last frame up while new shaders compile, as drawing with them sooner freezes the page. */
		renderWhenReady() {
			const now = performance.now()
			this.drawnAt ??= now

			// Drawn anyway after a while, for materials that keep changing or shaders that never report done.
			if (now - this.drawnAt < COMPILE_PATIENCE) {
				if (this.compiling) {
					return
				}

				if (!this.contextLost && this.hasNewShaders()) {
					const compiling = this.renderer
						.compileAsync(this.scene, this.camera)
						.catch(() => {})
						.then(() => {
							if (this.compiling === compiling) {
								this.compiling = null
							}
						})

					this.compiling = compiling
					return
				}
			}

			this.compiling = null
			this.drawnAt = now
			this.render()
			this.trigger("drawn")
		}

		/** Dev only: lets the bridge inspect the previewer. */
		exposeForDebug() {
			if (!__DEV__ || !IS_DEV_MODE) {
				return
			}
			Object.assign(window, { __btrScene: this })
		}

		remove() {
			if (this.started) {
				this.stop()
			}
			this.canvas.remove()
			this.sizeObserver.disconnect()
			this.sizedParent = null

			this.canvasEvents.abort()
			this.windowEvents.abort()
		}

		dispose(keepRenderer = this.sharesRenderer) {
			this.remove()
			this.contextEvents.abort()

			const textures = new Set<THREE.Texture>()

			this.scene.traverse((obj) => {
				const geometry = getUnknown(obj, "geometry")
				const skeleton = getUnknown(obj, "skeleton")

				if (geometry instanceof THREE.BufferGeometry) {
					geometry.dispose()
				}

				if (skeleton instanceof THREE.Skeleton) {
					skeleton.dispose()
				}

				if (obj instanceof THREE.DirectionalLight) {
					obj.dispose()
				}

				for (const material of [getUnknown(obj, "material")].flat()) {
					if (!(material instanceof THREE.Material)) {
						continue
					}

					for (const key of Object.keys(material)) {
						const value = getUnknown(material, key)

						if (value instanceof THREE.Texture) {
							textures.add(value)
						}
					}

					const uniforms = material instanceof THREE.ShaderMaterial ? material.uniforms : {}

					for (const uniform of Object.values<{ value: unknown }>(uniforms)) {
						if (uniform?.value instanceof THREE.Texture) {
							textures.add(uniform.value)
						}
					}

					material.dispose()
				}
			})

			for (const texture of textures) {
				texture.dispose()
			}

			if (keepRenderer) {
				return
			}

			this.renderer.dispose()
			// Browsers cap live contexts per page and drop the oldest past it, which may be another preview.
			this.renderer.forceContextLoss()
		}

		start() {
			if (this.started) {
				return
			}
			this.started = true

			let reported = false

			// Scheduled first, so one frame that throws can't stop the preview for good.
			const innerUpdate = () => {
				this._afId = requestAnimationFrame(innerUpdate)

				// Held back, a frame is only drawn to get things ready.
				if (isHeldBack()) {
					this.idleStep ??= untilIdle().then(() => {
						delete this.idleStep

						if (this.started) {
							step()
						}
					})
					return
				}

				step()
			}

			const step = () => {
				try {
					this.update()

					if (!this.sharesRenderer) {
						this.renderWhenReady()
					}
				} catch (err) {
					if (!reported) {
						reported = true
						console.error(err)
					}
				}
			}

			this._afId = requestAnimationFrame(innerUpdate)
			this.exposeForDebug()
		}

		stop() {
			if (!this.started) {
				return
			}
			this.started = false
			delete this.drawnAt

			if (this._afId !== undefined) {
				cancelAnimationFrame(this._afId)
			}
			delete this._afId
		}
	}

	class AvatarScene extends Scene {
		declare avatar: Avatar
		declare avatarOffset: { position: THREE.Vector3; rotation: THREE.Euler }
		declare hasInit?: boolean
		declare ground: THREE.Mesh
		declare groundClip: THREE.Plane

		constructor(renderer?: THREE.WebGLRenderer, shared = false) {
			super(renderer, shared)

			const avatar = (this.avatar = new RBXAvatar.Avatar())
			this.scene.add(avatar.root)

			this.avatarOffset = {
				position: new THREE.Vector3(),
				rotation: new THREE.Euler(),
			}

			const stand = new THREE.Mesh(
				new THREE.CylinderGeometry(2.5, 2.5, 0.1, 48),
				new THREE.MeshLambertMaterial({ color: 0xdbc775 }),
			)
			stand.frustumCulled = false
			stand.position.y = 0.05
			stand.receiveShadow = true
			this.scene.add(stand)

			const groundMat = new THREE.ShadowMaterial()
			groundMat.opacity = 0.5

			const ground = (this.ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), groundMat))
			ground.frustumCulled = false
			ground.rotation.x = -Math.PI / 2
			ground.position.y = 0.001
			ground.receiveShadow = true
			this.scene.add(ground)

			this.groundClip = new THREE.Plane(new THREE.Vector3(0, 1, 0))

			if (!this.sharesRenderer) {
				this.renderer.clippingPlanes.push(this.groundClip)
			}
		}

		override dispose(keepRenderer?: boolean) {
			this.avatar.dispose()
			super.dispose(keepRenderer)
		}

		override update() {
			super.update()

			this.avatar.offset.set(0, 0.1, 0).add(this.avatarOffset.position)
			this.avatar.offsetRot.copy(this.avatarOffset.rotation)

			this.avatar.update()

			// The avatar stays on its stand. Only what is cut off and shadowed moves down.
			this.ground.position.y = 0.001 - this.avatar.groundDepth
			this.groundClip.constant = this.avatar.groundDepth

			this.trigger("update")
		}

		override start() {
			super.start()

			if (!this.hasInit) {
				this.hasInit = true
				this.avatar.init()
			}
		}
	}

	return {
		createRenderer,
		Scene,
		AvatarScene,
	}
})()
