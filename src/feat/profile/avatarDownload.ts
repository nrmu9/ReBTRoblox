import { delay, formatFileName, getJson } from "@/core/util"
import { avatarToast } from "@/feat/avatar/toast"
import { addProfileMenuItem } from "@/feat/profile/profileMenu"
import { startDownload } from "@/pages/common"

// The largest full body render the thumbnails API makes; it comes with a clear background.
const RENDER_SIZE = "720x720"
const PENDING_TRIES = 4
const PENDING_WAIT = 1500

const renderUrl = async (userId: number): Promise<string | null> => {
	for (let attempt = 0; attempt < PENDING_TRIES; attempt++) {
		const json = await getJson(
			`https://thumbnails.roblox.com/v1/users/avatar?userIds=${userId}&size=${RENDER_SIZE}&format=Png&isCircular=false`,
		)
		const entry = json?.data?.[0]

		if (entry?.state === "Completed" && typeof entry.imageUrl === "string") {
			return entry.imageUrl
		}

		if (entry?.state !== "Pending") {
			return null
		}

		await delay(PENDING_WAIT)
	}

	return null
}

const download = async (userId: number) => {
	const [url, user] = await Promise.all([
		renderUrl(userId),
		getJson(`https://users.roblox.com/v1/users/${userId}`),
	])
	const image = url
		? await fetch(url)
				.then((res) => (res.ok ? res.blob() : null))
				.catch(() => null)
		: null

	if (!image) {
		avatarToast("Couldn't download the avatar. Try again in a moment.")
		return
	}

	const name = formatFileName(typeof user?.name === "string" ? user.name : "", String(userId))
	const blobUrl = URL.createObjectURL(image)
	startDownload(blobUrl, `${name}.png`)
	setTimeout(() => URL.revokeObjectURL(blobUrl), 10e3)
}

export const addAvatarDownload = (userId: number, signal: AbortSignal): void => {
	addProfileMenuItem(
		userId,
		{
			key: "avatar-download",
			label: () => "Download avatar",
			run: () => void download(userId),
		},
		signal,
	)
}
