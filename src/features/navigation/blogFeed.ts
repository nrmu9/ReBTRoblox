import { PassingError } from "@/util/passing"
import { storage } from "@/platform/extensionStorage"
import { contentScript } from "@/platform/messaging"
import { SHARED_DATA } from "@/platform/sharedData"
import type { BlogPost } from "@/platform/messages"
import { arrayOf, isRecord, str } from "@/api/check"
import { fetchFile } from "@/api/files"
import { MINUTE } from "@/util/time"

const readPost = (post: unknown) => {
	const url = isRecord(post) && post["page_type"] === "newsroom" ? post["url"] : null
	const date = isRecord(post) ? post["publishDate"] : null

	return isRecord(post) && typeof url === "string" && url && typeof date === "string" && date
		? { url, date, title: str(post["title"]) ?? "", desc: str(post["description"]) ?? "" }
		: null
}

const REQUEST_EVERY = 30 * MINUTE

class BlogFeedCache {
	lastRequest = 0

	fetching: Promise<BlogPost[]> | null = null
	cached: BlogPost[] | null = null

	// The time is stored because the Chrome background worker restarts far more often than this.
	canRequest() {
		return Date.now() > this.lastRequest + REQUEST_EVERY
	}

	request() {
		if (!this.fetching && this.canRequest()) {
			this.lastRequest = Date.now()

			// The newsroom's search index lists every post with its date and summary.
			const feedUrl = "https://about.roblox.com/search-index/en.json"

			const fetching = fetchFile(feedUrl).then(async (res) => {
				if (!res.ok) {
					throw new PassingError(`The blog feed answered ${res.status}`)
				}

				const list = arrayOf(await res.json(), readPost)

				if (!list) {
					throw new TypeError("The blog feed is not a list")
				}

				const posts = list.toSorted((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 3)

				this.cached = posts

				void storage.setMany({ cachedBlogFeedV3: posts, blogFeedFetchedAt: this.lastRequest })
				SHARED_DATA.set("blogfeed", this.cached)

				return this.cached
			})

			this.fetching = fetching.finally(() => {
				this.fetching = null
			})
		}

		return this.fetching || Promise.reject()
	}
}

const BlogFeed = new BlogFeedCache()

// Requests wait for this, or a worker that just woke would fetch again.
const loaded = new Promise<void>((resolve) => {
	void storage.get(["cachedBlogFeedV3", "blogFeedFetchedAt"]).then((data) => {
		if (data.cachedBlogFeedV3 && !BlogFeed.cached) {
			BlogFeed.cached = data.cachedBlogFeedV3
			BlogFeed.lastRequest = Math.max(BlogFeed.lastRequest, data.blogFeedFetchedAt ?? 0)
			SHARED_DATA.set("blogfeed", BlogFeed.cached)
		}

		resolve()
	})
})

contentScript.listenAll({
	requestBlogFeed(_, respond) {
		void loaded.then(() => {
			if (BlogFeed.cached) {
				respond(BlogFeed.cached, true)
			}

			void BlogFeed.request().then(
				(data) => respond(data),
				() => respond.cancel(),
			)
		})
	},
})
