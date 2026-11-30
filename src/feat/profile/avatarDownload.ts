import { defineFeature } from "@/core/features/define"
import { profileViewer } from "@/feat/profile/viewer"
import { api, orNull } from "@/api"
import { toast } from "@/ui/toast"
import { thumbnails } from "@/api/cache"
import { formatFileName } from "@/core/util"
import { addProfileMenuItem } from "@/feat/profile/profileMenu"
import { startDownload } from "@/core/download"

// The largest full body render the thumbnails API makes; it comes with a clear background.
const RENDER_SIZE = "720x720"

// Pending renders are asked again by the cache.
const renderUrl = (userId: number): Promise<string | null> =>
	thumbnails.get({ type: "Avatar", id: userId, size: RENDER_SIZE })

const download = async (userId: number) => {
	const [url, user] = await Promise.all([renderUrl(userId), orNull(api.users.byId({ userId }))])
	const image = url
		? await fetch(url)
				.then((res) => (res.ok ? res.blob() : null))
				.catch(() => null)
		: null

	if (!image) {
		toast({ text: "Couldn't download the avatar. Try again in a moment." })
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

export const avatarDownloadFeature = defineFeature({
	id: "avatarDownload",
	settings: "profile.avatarDownload",
	pages: "profile",
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (viewer) {
			addAvatarDownload(viewer.userId, ctx.signal)
		}
	},
})
