import { storage } from "@/platform/extensionStorage"
import { contentScript } from "@/platform/messaging"
import { SHARED_DATA } from "@/platform/sharedData"

const BlogFeed = {
	lastRequest: 0,

	fetching: null as Promise<any[]> | null,
	cached: null as any[] | null,

	// The time is stored, as the Chrome background worker restarts far more often than this.
	canRequest() {
		return Date.now() > this.lastRequest + 30 * 60e3
	},

	request() {
		if (!this.fetching && this.canRequest()) {
			this.lastRequest = Date.now()

			// The newsroom's search index lists every post with its date and summary.
			const feedUrl = "https://about.roblox.com/search-index/en.json"

			this.fetching = fetch(feedUrl).then(async (res) => {
				const json: any[] = await res.json()

				const posts = json
					.filter((post) => post.page_type === "newsroom" && post.publishDate && post.url)
					.toSorted((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate))
					.slice(0, 3)
					.map((post) => ({
						url: post.url,
						date: post.publishDate,
						title: post.title ?? "",
						desc: post.description ?? "",
					}))

				this.cached = posts

				void storage.setMany({ cachedBlogFeedV3: posts, blogFeedFetchedAt: this.lastRequest })
				SHARED_DATA.set("blogfeed", this.cached)

				return this.cached
			})

			this.fetching.finally(() => {
				this.fetching = null
			})
		}

		return this.fetching || Promise.reject()
	},
}

// Requests wait for this, or a worker that just woke would fetch again.
const loaded = new Promise<void>((resolve) => {
	void storage.get(["cachedBlogFeedV3", "blogFeedFetchedAt"]).then((data) => {
		if (data.cachedBlogFeedV3 && !BlogFeed.cached) {
			BlogFeed.cached = data.cachedBlogFeedV3
			BlogFeed.lastRequest = Math.max(BlogFeed.lastRequest, Number(data.blogFeedFetchedAt) || 0)
			SHARED_DATA.set("blogfeed", BlogFeed.cached)
		}

		resolve()
	})
})

void storage.remove("cachedBlogFeedV2")

contentScript.listenAll({
	requestBlogFeed(_, respond) {
		void loaded.then(() => {
			if (BlogFeed.cached) {
				respond(BlogFeed.cached, true)
			}

			BlogFeed.request().then(
				(data: any) => respond(data),
				() => respond.cancel(),
			)
		})
	},
})
