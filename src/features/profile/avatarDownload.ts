import { defineFeature } from "@/runtime/define"
import { profileViewer } from "@/features/profile/viewer"
import { api, orNull } from "@/api"
import { toast } from "@/ui/toast"
import { thumbnails } from "@/api/cache"
import { formatFileName } from "@/util"
import { addProfileMenuItem } from "@/features/profile/profileMenu"
import { downloadBlob } from "@/dom/download"
import { fetchFile } from "@/api/files"
import type { UserId } from "@/api/ids"

// The largest full body render the thumbnails API makes. It comes with a clear background.
const RENDER_SIZE = "720x720"

// Pending renders are asked again by the cache.
const renderUrl = (userId: UserId): Promise<string | null> =>
	thumbnails.get({ type: "Avatar", id: userId, size: RENDER_SIZE })

const download = async (userId: UserId) => {
	const [url, user] = await Promise.all([renderUrl(userId), orNull(api.users.byId({ userId }))])
	const image = url
		? await fetchFile(url)
				.then((res) => (res.ok ? res.blob() : null))
				.catch(() => null)
		: null

	if (!image) {
		toast({ text: "Couldn't download the avatar. Try again in a moment." })
		return
	}

	const name = formatFileName(user?.name ?? "", String(userId))
	downloadBlob(image, `${name}.png`)
}

export const addAvatarDownload = (userId: UserId, signal: AbortSignal): void => {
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
