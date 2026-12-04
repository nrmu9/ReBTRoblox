import { startDownload } from "@/dom/download"
import { IS_DEV_MODE } from "@/platform/env"
import { html } from "@/dom/html"
import { find } from "@/dom/query"
import { formatFileName, must } from "@/util"
import { canDownloadAsset } from "@/features/assetTools/canDownload"
import { toolButton } from "@/features/assetTools/toolButton"
import { SETTINGS } from "@/platform/settings"
import { AssetCache } from "@/engine/AssetCache"
import { AccessoryAssetTypeIds, getAssetFileType, InvalidDownloadableAssetTypeIds } from "@/engine/assetTypes"
import { AssetType } from "@/engine/Constants"
import { menu, menuItem, type Menu } from "@/ui/menu"
import { on } from "@/dom/events"

interface DownloadOption {
	label: string
	/** The format asked of AssetCache, or obj for a mesh made into a .obj. */
	format?: string
	suffix?: string
}

const optionsFor = (assetTypeId: number | null): DownloadOption[] => {
	if (assetTypeId === AssetType.Mesh) {
		return [{ label: "Download as .mesh" }, { label: "Download as .obj", format: "obj" }]
	}

	if (assetTypeId === AssetType.Head || assetTypeId === AssetType.DynamicHead) {
		return [
			{ label: "Download MeshPart", format: "avatar_meshpart_head", suffix: "meshpart" },
			{ label: "Download SpecialMesh", suffix: "specialmesh" },
		]
	}

	if (assetTypeId !== null && AccessoryAssetTypeIds.includes(assetTypeId)) {
		// Layered clothing has no SpecialMesh.
		return assetTypeId <= AssetType.WaistAccessory
			? [
					{ label: "Download MeshPart", format: "avatar_meshpart_accessory", suffix: "meshpart" },
					{ label: "Download SpecialMesh", suffix: "specialmesh" },
				]
			: [{ label: "Download", format: "avatar_meshpart_accessory" }]
	}

	return [{ label: "Download" }]
}

/** A mesh's first lod as a Wavefront .obj. */
const meshToObj = (assetId: number, onDone: (obj: string) => void) =>
	AssetCache.loadMesh(assetId, (loaded) => {
		const mesh = must(loaded, "mesh")
		const lines: string[] = []

		lines.push("o Mesh")

		for (let i = 0, len = mesh.vertices.length; i < len; i += 3) {
			lines.push(`v ${mesh.vertices[i]} ${mesh.vertices[i + 1]} ${mesh.vertices[i + 2]}`)
		}

		lines.push("")

		for (let i = 0, len = mesh.normals.length; i < len; i += 3) {
			lines.push(`vn ${mesh.normals[i]} ${mesh.normals[i + 1]} ${mesh.normals[i + 2]}`)
		}

		lines.push("")

		for (let i = 0, len = mesh.uvs.length; i < len; i += 2) {
			lines.push(`vt ${mesh.uvs[i]} ${mesh.uvs[i + 1]}`)
		}

		lines.push("")

		// Only the first lod.
		const faces = mesh.faces.subarray((mesh.lods[0] ?? 0) * 3, (mesh.lods[1] ?? 0) * 3)

		for (let i = 0, len = faces.length; i < len; i += 3) {
			const a = (faces[i] ?? 0) + 1
			const b = (faces[i + 1] ?? 0) + 1
			const c = (faces[i + 2] ?? 0) + 1
			lines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`)
		}

		onDone(lines.join("\n"))
	})

export const initDownloadButton = async (assetId: number, assetTypeId: number | null, isBundle?: boolean) => {
	if (isBundle) {
		return
	}

	if (
		!SETTINGS.get("itemdetails.downloadButton") ||
		(assetTypeId !== null && InvalidDownloadableAssetTypeIds.includes(assetTypeId))
	) {
		return
	}

	const canDownload = await canDownloadAsset(assetId, assetTypeId)
	if (!canDownload) {
		return
	}

	const btnCont = html`<div class="btr-download-button-container"></div>`
	const downloadButton = toolButton({
		glyph: "download",
		label: "Download",
		className: "btr-download-button",
	})
	btnCont.append(downloadButton)

	/** Tries the markup, then the metadata, which does not depend on the layout. */
	const getItemName = () => {
		const heading = find(
			document,
			"#item-container .item-name-container h2, #item-details-container h1, .item-name-container h1",
		)

		return (
			heading?.textContent?.trim() ||
			find<HTMLMetaElement>(document, 'meta[property="og:title"]')?.content ||
			""
		)
	}

	const save = (data: BlobPart, extension: string, suffix?: string) => {
		const name = formatFileName(getItemName(), assetId.toString())
		const fileName = `${name}${suffix ? `_${suffix}` : ""}.${extension}`

		const blobUrl = URL.createObjectURL(new Blob([data], { type: "binary/octet-stream" }))
		startDownload(blobUrl, fileName)
		URL.revokeObjectURL(blobUrl)
	}

	const setLoading = (loading: boolean) => {
		downloadButton.classList.toggle("disabled", loading)
		downloadButton.classList.toggle("loading", loading)
		downloadButton.setAttribute("aria-disabled", String(loading))
	}

	const download = ({ format, suffix }: DownloadOption) => {
		if (downloadButton.classList.contains("disabled")) {
			return
		}

		setLoading(true)

		if (format === "obj") {
			meshToObj(assetId, (obj) => {
				setLoading(false)
				save(obj, "obj", suffix)
			})
			return
		}

		AssetCache.loadBuffer(
			assetId,
			{ browserAssetRequest: assetTypeId === AssetType.Audio, format },
			(buffer: ArrayBuffer | null) => {
				setLoading(false)

				if (!buffer) {
					alert("Couldn't download this item")
					return
				}

				// No case matches 0, the same as an unknown type.
				save(buffer, getAssetFileType(assetTypeId ?? 0, buffer), suffix)
			},
		)
	}

	const options = optionsFor(assetTypeId)
	const single = options.length === 1 && !(IS_DEV_MODE && assetTypeId === AssetType.Mesh)

	if (single) {
		// A link too, so it can be opened or copied as Roblox's file.
		downloadButton.href = AssetCache.toAssetUrl(assetId)
		on(downloadButton, "click", (ev: MouseEvent) => {
			ev.preventDefault()
			download(options[0]!)
		})

		return btnCont
	}

	downloadButton.setAttribute("aria-haspopup", "menu")
	downloadButton.setAttribute("aria-expanded", "false")
	let shown: Menu | null = null

	on(downloadButton, "click", (ev: MouseEvent) => {
		ev.preventDefault()

		if (shown) {
			shown.close()
			return
		}

		if (downloadButton.classList.contains("disabled")) {
			return
		}

		const items = options.map((option) =>
			menuItem({
				label: option.label,
				onSelect: () => {
					shown?.close()
					download(option)
				},
			}),
		)

		if (IS_DEV_MODE && assetTypeId === AssetType.Mesh) {
			items.push(
				menuItem({
					label: "Print to console",
					onSelect: () => {
						shown?.close()
						AssetCache.loadMesh(assetId, (mesh) => console.log(mesh))
					},
				}),
			)
		}

		shown = menu(downloadButton, items, {
			label: "Download",
			className: "btr-download-menu",
			onClose: () => {
				shown = null
			},
		})
	})

	return btnCont
}
