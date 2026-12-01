import { startDownload } from "@/dom/download"
import { IS_DEV_MODE } from "@/platform/env"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { req, find } from "@/dom/query"
import { formatFileName, must } from "@/util"
import { canDownloadAsset } from "@/features/assetTools/canDownload"
import { SETTINGS } from "@/platform/settings"
import { AssetCache } from "@/engine/AssetCache"
import { AccessoryAssetTypeIds, getAssetFileType, InvalidDownloadableAssetTypeIds } from "@/engine/assetTypes"
import { AssetType } from "@/engine/Constants"
import { on } from "@/dom/events"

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

	const btnCont = html` <div class="btr-download-button-container">
		<a class="btr-download-button">
			<span class="btr-icon-download"></span>
		</a>
	</div>`

	const downloadButton = req<HTMLAnchorElement>(btnCont, "a")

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

	const download = (data: BlobPart, extension: string, suffix?: string) => {
		const name = formatFileName(getItemName(), assetId.toString())
		const fileName = `${name}${suffix ? `_${suffix}` : ""}.${extension}`

		const blobUrl = URL.createObjectURL(new Blob([data], { type: "binary/octet-stream" }))
		startDownload(blobUrl, fileName)
		URL.revokeObjectURL(blobUrl)
	}

	const doNamedDownload = (event: Event) => {
		const target = event.currentTarget
		event.preventDefault()

		if (downloadButton.classList.contains("disabled")) {
			return
		}

		downloadButton.classList.add("disabled")
		downloadButton.classList.add("loading")

		const format = (target as HTMLElement).getAttribute("format") ?? undefined
		const suffix = (target as HTMLElement).getAttribute("suffix") ?? undefined

		if (format === "obj") {
			AssetCache.loadMesh(assetId, (loaded) => {
				downloadButton.classList.remove("disabled")
				downloadButton.classList.remove("loading")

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

				// only use the first lod
				const faces = mesh.faces.subarray((mesh.lods[0] ?? 0) * 3, (mesh.lods[1] ?? 0) * 3)

				for (let i = 0, len = faces.length; i < len; i += 3) {
					const a = (faces[i] ?? 0) + 1
					const b = (faces[i + 1] ?? 0) + 1
					const c = (faces[i + 2] ?? 0) + 1
					lines.push(`f ${a}/${a}/${a} ${b}/${b}/${b} ${c}/${c}/${c}`)
				}

				download(lines.join("\n"), "obj", suffix)
			})
		} else {
			AssetCache.loadBuffer(
				assetId,
				{ browserAssetRequest: assetTypeId === AssetType.Audio, format: format },
				(buffer: ArrayBuffer | null) => {
					downloadButton.classList.remove("disabled")
					downloadButton.classList.remove("loading")

					if (!buffer) {
						alert("Couldn't download this item")
						return
					}

					// No case matches 0, the same as an unknown type.
					download(buffer, getAssetFileType(assetTypeId ?? 0, buffer), suffix)
				},
			)
		}
	}

	const assetUrl = AssetCache.toAssetUrl(assetId)

	if (assetTypeId === AssetType.Mesh) {
		const popoverTemplate = html` <div class="btr-download-popover">
			<ul>
				<li>
					<a class="btr-download" href="${assetUrl}">Download as .mesh</a>
				</li>
				<li>
					<a class="btr-download" format="obj">Download as .obj</a>
				</li>
			</ul>
		</div>`

		if (IS_DEV_MODE) {
			req(popoverTemplate, "ul").append(
				html` <li>
					<a class="btr-log-mesh">Print to console</a>
				</li>`,
			)

			on(btnCont, "click", ".btr-log-mesh", () => {
				AssetCache.loadMesh(assetId, (mesh) => {
					console.log(mesh)
				})
			})
		}

		on(downloadButton, "click", (event) => {
			event.preventDefault()
			event.stopPropagation()
			popoverTemplate.classList.toggle("visible")
		})

		on(document, "click", (_event) => {
			if (popoverTemplate.classList.contains("visible")) {
				popoverTemplate.classList.toggle("visible")
			}
		})

		downloadButton.after(popoverTemplate)
		on(btnCont, "click", ".btr-download", doNamedDownload)
	} else if (assetTypeId === AssetType.Head || assetTypeId === AssetType.DynamicHead) {
		downloadButton.dataset["toggle"] = "popover"
		downloadButton.dataset["bind"] = "popover-btr-download"

		const popoverTemplate = html` <div class="rbx-popover-content" data-toggle="popover-btr-download">
			<ul class="dropdown-menu" role="menu">
				<li>
					<a class="btr-download" format="avatar_meshpart_head" suffix="meshpart" href="${assetUrl}"
						>Download MeshPart</a
					>
				</li>
				<li>
					<a class="btr-download" suffix="specialmesh">Download SpecialMesh</a>
				</li>
			</ul>
		</div>`

		downloadButton.after(popoverTemplate)
		on(btnCont, "click", ".btr-download", doNamedDownload)
	} else if (assetTypeId !== null && AccessoryAssetTypeIds.includes(assetTypeId)) {
		if (assetTypeId <= AssetType.WaistAccessory) {
			downloadButton.dataset["toggle"] = "popover"
			downloadButton.dataset["bind"] = "popover-btr-download"

			const popoverTemplate = html` <div class="rbx-popover-content" data-toggle="popover-btr-download">
				<ul class="dropdown-menu" role="menu">
					<li>
						<a
							class="btr-download"
							format="avatar_meshpart_accessory"
							suffix="meshpart"
							href="${assetUrl}"
							>Download MeshPart</a
						>
					</li>
					<li>
						<a class="btr-download" suffix="specialmesh">Download SpecialMesh</a>
					</li>
				</ul>
			</div>`

			downloadButton.after(popoverTemplate)
			on(btnCont, "click", ".btr-download", doNamedDownload)
		} else {
			downloadButton.href = assetUrl
			downloadButton.setAttribute("format", "avatar_meshpart_accessory")
			on(downloadButton, "click", doNamedDownload)
		}
	} else {
		downloadButton.href = assetUrl
		on(downloadButton, "click", doNamedDownload)
	}

	if (downloadButton.dataset["toggle"]) {
		setTimeout(() => {
			injectScript.call("setupPopovers")
		}, 0)
	}

	return btnCont
}
