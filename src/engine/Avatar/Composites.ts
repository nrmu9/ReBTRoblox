import * as THREE from "three"
import { AssetCache } from "@/engine/AssetCache"
import { RBXAvatar } from "@/engine/Avatar/Avatar"
import type { Mesh } from "@/engine/Parser/MeshParser"
import { must } from "@/util"
import { getUnknown } from "@/util/unknown"
import { isMesh } from "@/engine/meshes"

export interface CompositeSource {
	toTexture(): THREE.Texture
	onUpdate(fn: () => void): void
	removeOnUpdate(fn: () => void): void
	getImage(): CanvasImageSource
}

/** The clothing slots the composites draw. The avatar's sources hold more than these. */
export interface CompositeSources {
	pants: CompositeSource
	shirt: CompositeSource
	tshirt: CompositeSource
}

type TexturedMaterial = THREE.Material & { map: THREE.Texture | null }

export const RBXComposites = (() => {
	const localAsset = (path: string) => must(RBXAvatar.LocalAssets[path], path)

	const rendererSize = new THREE.Vector2()

	/** Draws a scene onto a 2d canvas. The renderer's own only grows, as resizing it waits on the GPU. */
	const renderInto = (
		renderer: THREE.WebGLRenderer,
		ctx: CanvasRenderingContext2D,
		scene: THREE.Scene,
		camera: THREE.Camera,
		width: number,
		height: number,
	) => {
		const size = renderer.getSize(rendererSize)

		if (size.x < width || size.y < height) {
			renderer.setSize(Math.max(size.x, width), Math.max(size.y, height), false)
		}

		renderer.setViewport(0, 0, width, height)
		renderer.render(scene, camera)

		// The viewport starts at the bottom left.
		const { domElement } = renderer
		ctx.drawImage(domElement, 0, domElement.height - height, width, height, 0, 0, width, height)
	}

	class CompositeTexture {
		declare canvas: HTMLCanvasElement
		declare context: CanvasRenderingContext2D
		declare scene: THREE.Scene
		/** Set by each kind of composite. */
		declare camera: THREE.OrthographicCamera
		declare updateListeners: ((texture: CompositeTexture) => void)[]
		declare loaders: Promise<unknown>[]
		declare width: number
		declare height: number
		declare needsUpdate: boolean
		declare unlisten: (() => void)[]

		constructor(width: number, height: number) {
			this.canvas = document.createElement("canvas")
			this.context = must(this.canvas.getContext("2d"), "composite canvas")

			this.scene = new THREE.Scene()

			this.updateListeners = []
			this.loaders = []
			this.unlisten = []

			this.width = width
			this.height = height

			this.canvas.width = this.width
			this.canvas.height = this.height

			this.requestUpdate()
		}

		listen(source: CompositeSource, fn: () => void) {
			source.onUpdate(fn)
			this.unlisten.push(() => source.removeOnUpdate(fn))
		}

		watch(source: CompositeSource) {
			this.listen(source, () => this.requestUpdate())
		}

		applySource(source: CompositeSource, material: TexturedMaterial) {
			material.map = source.toTexture()

			this.listen(source, () => {
				material.map?.dispose()
				material.map = source.toTexture()
			})
		}

		dispose() {
			for (const unlisten of this.unlisten.splice(0)) {
				unlisten()
			}

			this.scene.traverse((obj) => {
				if (isMesh(obj)) {
					obj.geometry.dispose()
					const material = obj.material
					if (material instanceof THREE.Material) {
						const map = getUnknown(material, "map")
						if (map instanceof THREE.Texture) {
							map.dispose()
						}
						material.dispose()
					}
				}
			})

			this.updateListeners = []
		}

		beforeComposite() {}
		afterComposite() {}

		requestUpdate() {
			this.needsUpdate = true
		}

		update(renderer: THREE.WebGLRenderer) {
			this.needsUpdate = false

			this.context.clearRect(0, 0, this.width, this.height)
			this.beforeComposite()

			renderInto(renderer, this.context, this.scene, this.camera, this.width, this.height)

			this.afterComposite()

			for (const fn of this.updateListeners) {
				fn(this)
			}
		}

		drawImage(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
			ctx.drawImage(this.canvas, 0, 0, this.width, this.height, 0, 0, canvas.width, canvas.height)
		}

		onUpdate(fn: (texture: CompositeTexture) => void) {
			this.updateListeners.push(fn)
		}
	}

	class R6Composite extends CompositeTexture {
		declare sources: CompositeSources

		constructor(sources: CompositeSources) {
			super(1024, 512)
			this.sources = sources

			const size = 2

			this.camera = new THREE.OrthographicCamera(-size / 2, size / 2, size / 4, -size / 4, 0.1, 100)
			this.scene.scale.set(size / 1024, size / 1024, size / 1024)
			this.camera.position.set(size / 2, size / 4, 10)
			this.camera.rotation.set(0, 0, 0)
			this.camera.updateProjectionMatrix()

			const pantsmesh = new THREE.Mesh(
				undefined,
				new THREE.MeshBasicMaterial({
					transparent: true,
				}),
			)
			pantsmesh.frustumCulled = false
			pantsmesh.renderOrder = 1
			this.scene.add(pantsmesh)

			const shirtmesh = new THREE.Mesh(
				undefined,
				new THREE.MeshBasicMaterial({
					transparent: true,
				}),
			)
			shirtmesh.frustumCulled = false
			shirtmesh.renderOrder = 2
			this.scene.add(shirtmesh)

			const tshirtmesh = new THREE.Mesh(
				undefined,
				new THREE.MeshBasicMaterial({
					transparent: true,
				}),
			)
			tshirtmesh.frustumCulled = false
			tshirtmesh.renderOrder = 3
			this.scene.add(tshirtmesh)

			this.applySource(this.sources.pants, pantsmesh.material)
			this.applySource(this.sources.shirt, shirtmesh.material)
			this.applySource(this.sources.tshirt, tshirtmesh.material)

			this.watch(this.sources.pants)
			this.watch(this.sources.shirt)
			this.watch(this.sources.tshirt)

			let meshUrl = localAsset("res/previewer/compositing/CompositShirtTemplate.mesh")
			this.loaders.push(
				AssetCache.loadMesh(
					true,
					meshUrl,
					(mesh: Mesh | null) => mesh && RBXAvatar.applyMesh(shirtmesh, mesh),
				),
			)

			meshUrl = localAsset("res/previewer/compositing/CompositPantsTemplate.mesh")
			this.loaders.push(
				AssetCache.loadMesh(
					true,
					meshUrl,
					(mesh: Mesh | null) => mesh && RBXAvatar.applyMesh(pantsmesh, mesh),
				),
			)

			meshUrl = localAsset("res/previewer/compositing/CompositTShirt.mesh")
			this.loaders.push(
				AssetCache.loadMesh(
					true,
					meshUrl,
					(mesh: Mesh | null) => mesh && RBXAvatar.applyMesh(tshirtmesh, mesh),
				),
			)
		}
	}

	class R15TorsoComposite extends CompositeTexture {
		declare sources: CompositeSources

		constructor(sources: CompositeSources) {
			super(388, 272)
			this.sources = sources

			this.camera = new THREE.OrthographicCamera(
				-this.width / 2,
				this.width / 2,
				this.height / 2,
				-this.height / 2,
				0.1,
				1000,
			)
			this.camera.position.set(this.width / 2, this.height / 2, 10)
			this.camera.rotation.set(0, 0, 0)
			this.camera.updateProjectionMatrix()

			const pantsmesh = new THREE.Mesh(
				undefined,
				new THREE.MeshBasicMaterial({
					transparent: true,
				}),
			)
			pantsmesh.frustumCulled = false
			pantsmesh.renderOrder = 1
			this.scene.add(pantsmesh)

			const shirtmesh = new THREE.Mesh(
				undefined,
				new THREE.MeshBasicMaterial({
					transparent: true,
				}),
			)
			shirtmesh.frustumCulled = false
			shirtmesh.renderOrder = 2
			this.scene.add(shirtmesh)

			this.applySource(this.sources.pants, pantsmesh.material)
			this.applySource(this.sources.shirt, shirtmesh.material)

			this.watch(this.sources.pants)
			this.watch(this.sources.shirt)
			this.watch(this.sources.tshirt)

			const meshUrl = localAsset("res/previewer/compositing/R15CompositTorsoBase.mesh")
			this.loaders.push(
				AssetCache.loadMesh(true, meshUrl, (mesh: Mesh | null) => {
					if (!mesh) {
						return
					}

					RBXAvatar.applyMesh(shirtmesh, mesh)
					RBXAvatar.applyMesh(pantsmesh, mesh)
				}),
			)
		}

		override afterComposite() {
			this.context.drawImage(this.sources.tshirt.getImage(), 2, 74, 128, 128)
		}
	}

	class R15LimbComposite extends CompositeTexture {
		constructor(source: CompositeSource, meshUrl: string) {
			super(264, 284)

			this.camera = new THREE.OrthographicCamera(
				-this.width / 2,
				this.width / 2,
				this.height / 2,
				-this.height / 2,
				0.1,
				100,
			)
			this.camera.position.set(this.width / 2, this.height / 2, 10)
			this.camera.rotation.set(0, 0, 0)
			this.camera.updateProjectionMatrix()

			const obj = new THREE.Mesh(
				undefined,
				new THREE.MeshBasicMaterial({
					transparent: true,
				}),
			)
			obj.frustumCulled = false
			this.scene.add(obj)

			this.applySource(source, obj.material)
			this.watch(source)

			this.loaders.push(
				AssetCache.loadMesh(
					true,
					meshUrl,
					(mesh: Mesh | null) => mesh && RBXAvatar.applyMesh(obj, mesh),
				),
			)
		}
	}

	class R15LeftArmComposite extends R15LimbComposite {
		constructor(sources: CompositeSources) {
			super(sources.shirt, localAsset("res/previewer/compositing/R15CompositLeftArmBase.mesh"))
		}
	}
	class R15RightArmComposite extends R15LimbComposite {
		constructor(sources: CompositeSources) {
			super(sources.shirt, localAsset("res/previewer/compositing/R15CompositRightArmBase.mesh"))
		}
	}
	class R15LeftLegComposite extends R15LimbComposite {
		constructor(sources: CompositeSources) {
			super(sources.pants, localAsset("res/previewer/compositing/R15CompositLeftArmBase.mesh"))
		}
	}
	class R15RightLegComposite extends R15LimbComposite {
		constructor(sources: CompositeSources) {
			super(sources.pants, localAsset("res/previewer/compositing/R15CompositRightArmBase.mesh"))
		}
	}

	return {
		renderInto,
		CompositeTexture,
		R6Composite,

		R15TorsoComposite,
		R15LeftArmComposite,
		R15RightArmComposite,
		R15LeftLegComposite,
		R15RightLegComposite,
	}
})()
