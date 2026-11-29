import { api, orNull } from "@/api"
import { delay, formatFileName } from "@/core/util"
import { avatarToast } from "@/feat/avatar/toast"
import { addProfileMenuItem } from "@/feat/profile/profileMenu"
import { startDownload } from "@/pages/common"

// The largest full body render the thumbnails API makes; it comes with a clear background.
const RENDER_SIZE = "720x720"
const PENDING_TRIES = 4
const PENDING_WAIT = 1500

const renderUrl = async (userId: number): Promise<string | null> => {
	for (let attempt = 0; attempt < PENDING_TRIES; attempt++) {
		const thumbs = await orNull(
			api.thumbnails.of({ kind: "users/avatar", ids: [userId], size: RENDER_SIZE, isCircular: false }),
		)
		const entry = thumbs?.[0]

		if (entry?.state === "Completed" && entry.imageUrl) {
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
	const [url, user] = await Promise.all([renderUrl(userId), orNull(api.users.byId({ userId }))])
	const image = url
		? await fetch(url)
				.then((res) => (res.ok ? res.blob() : null))
				.catch(() => null)
		: null

	if (!image) {
		avatarToast("Couldn't download the avatar. Try again in a moment.")
		return
	}

	const name = formatFileName(user?.name ?? "", String(userId))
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
