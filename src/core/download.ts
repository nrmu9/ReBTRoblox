export function startDownload(blobUrl: string, fileName: string) {
	const link = document.createElement("a")
	link.setAttribute("download", fileName || "file")
	link.setAttribute("href", blobUrl)
	document.body.append(link)
	link.click()
	link.remove()
}
