import { delay } from "@/util/delay"
import type { ServerDetails } from "@/platform/messages"
import { isUnanswered, type ScanState, type ScanStatus } from "@/features/servers/filterRules"
import { SECOND } from "@/util/time"

/** A page of Roblox's server list. */
export interface ServerPage {
	data: unknown[]
	nextPageCursor?: unknown
}

export interface ScanSource {
	/** Pages count from 1. Throws when Roblox won't give one. */
	loadPage: (index: number) => Promise<ServerPage>
	lookUp: (server: unknown) => Promise<ServerDetails | null>
	passes: (details: ServerDetails | null) => boolean
	/** Whether the answer was enough to tell. */
	canJudge: (details: ServerDetails | null) => boolean
	onProgress: () => void
	wait?: (ms: number) => Promise<void>
}

const LOOKUPS_AT_ONCE = 12
/** Longer than a refusal is cached (src/features/servers/serverDetails.ts). */
const RETRY_AFTER = 16 * SECOND

/** Reads through the servers in order and keeps the ones that pass the filters. */
export class ServerScan {
	readonly matches: unknown[] = []
	private checked = 0
	private unknown = 0
	private page = 1
	private offset = 0
	private wanted = 0
	private running: Promise<void> | null = null
	private end: "done" | "stopped" | "failed" | null = null

	constructor(private readonly source: ScanSource) {}

	get over(): boolean {
		return this.end !== null
	}

	get status(): ScanStatus {
		const state: ScanState = this.end ?? (this.running ? "looking" : "paused")
		return { state, checked: this.checked, matches: this.matches.length, unknown: this.unknown }
	}

	/** Looks servers up until this many pass or the list ends. */
	until(count: number): void {
		this.wanted = Math.max(this.wanted, count)

		if (this.running || this.over) {
			return
		}

		this.running = this.run().finally(() => {
			this.running = null
			this.source.onProgress()
		})
		this.source.onProgress()
	}

	stop(): void {
		this.finish("stopped")
	}

	/** Picks up where it stopped or failed. */
	resume(): void {
		if (this.end !== "done") {
			this.end = null
		}
	}

	private finish(end: "done" | "stopped" | "failed") {
		if (!this.over) {
			this.end = end
			this.source.onProgress()
		}
	}

	private async run() {
		while (!this.over && this.matches.length < this.wanted) {
			let page: ServerPage

			try {
				page = await this.source.loadPage(this.page)
			} catch {
				this.finish("failed")
				return
			}

			const batch = page.data.slice(this.offset, this.offset + LOOKUPS_AT_ONCE)
			const details = await this.lookUpAll(batch)

			if (this.over) {
				return
			}

			if (batch.length && details.every(isUnanswered)) {
				this.finish("failed")
				return
			}

			batch.forEach((server, index) => {
				const found = details[index] ?? null

				if (this.source.passes(found)) {
					this.matches.push(server)
				} else if (!this.source.canJudge(found)) {
					this.unknown++
				}
			})

			this.checked += batch.length
			this.offset += batch.length

			if (this.offset >= page.data.length) {
				if (!page.nextPageCursor) {
					this.finish("done")
					return
				}

				this.page++
				this.offset = 0
			}

			this.source.onProgress()
		}
	}

	/** Asks once more after a pause when Roblox left most of them unanswered. */
	private async lookUpAll(batch: unknown[]): Promise<Array<ServerDetails | null>> {
		const details = await Promise.all(batch.map((server) => this.source.lookUp(server)))

		if (this.over || details.filter(isUnanswered).length * 2 <= batch.length) {
			return details
		}

		await (this.source.wait ?? delay)(RETRY_AFTER)

		return this.over
			? details
			: Promise.all(
					details.map((found, index) =>
						isUnanswered(found) ? this.source.lookUp(batch[index]) : found,
					),
				)
	}
}
