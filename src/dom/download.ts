import { MINUTE } from "@/util/time"

function startDownload(blobUrl: string, fileName: string) {
	const link = document.createElement("a")
	link.setAttribute("download", fileName || "file")
	link.setAttribute("href", blobUrl)
	document.body.append(link)
	link.click()
	link.remove()
}

// Firefox may still read the blob after click() returns.
const REVOKE_AFTER = MINUTE

export function downloadBlob(blob: Blob, fileName: string) {
	const blobUrl = URL.createObjectURL(blob)
	startDownload(blobUrl, fileName)
	setTimeout(() => URL.revokeObjectURL(blobUrl), REVOKE_AFTER)
}
