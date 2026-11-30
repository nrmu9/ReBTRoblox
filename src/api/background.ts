import { callApi, type ParamsOf, type ResultOf } from "@/api"
import type { AssetLookup } from "@/api/endpoints/assets"
import { ApiError, isApiError, type ApiErrorKind } from "@/api/request"
import { IS_BACKGROUND_PAGE, IS_CHROME } from "@/platform/env"
import { backgroundScript, contentScript } from "@/platform/messaging"

/** Endpoints Chrome refuses content scripts: the page's CORS applies to them, and these headers or hosts fail it. */
export const BACKGROUND_ENDPOINTS = ["assets.locate", "store.passInfo"] as const

export type BackgroundEndpoint = (typeof BACKGROUND_ENDPOINTS)[number]

export type BackgroundAnswer =
	{ ok: true; result: unknown } | { ok: false; kind: ApiErrorKind; status: number; url: string }

const isBackgroundEndpoint = (name: unknown): name is BackgroundEndpoint =>
	(BACKGROUND_ENDPOINTS as readonly unknown[]).includes(name)

/** Calls the endpoint from the background; there, directly. Throws an ApiError like `api`. */
export const inBackground = async <N extends BackgroundEndpoint>(
	name: N,
	params: ParamsOf<N>,
): Promise<ResultOf<N>> => {
	if (IS_BACKGROUND_PAGE) {
		return callApi(name, params)
	}

	const answer = await backgroundScript.ask("apiInBackground", { name, params })

	if (answer?.ok) {
		return answer.result as ResultOf<N>
	}

	throw new ApiError(answer?.kind ?? "network", answer?.url ?? "", name, answer?.status ?? 0)
}

/** Where an asset's file is; asked from the background when Chrome would refuse its headers here. */
export const locateAsset = (lookup: AssetLookup): Promise<ResultOf<"assets.locate">> =>
	lookup.browserAssetRequest || (IS_CHROME && lookup.format)
		? inBackground("assets.locate", lookup)
		: callApi("assets.locate", lookup)

const failure = (err: unknown): BackgroundAnswer =>
	isApiError(err)
		? { ok: false, kind: err.kind, status: err.status, url: err.url }
		: { ok: false, kind: "network", status: 0, url: "" }

/** For the background page: answers content scripts' `inBackground` calls. */
export const answerBackgroundCalls = (): void => {
	contentScript.listen("apiInBackground", ({ name, params }, respond) => {
		if (!isBackgroundEndpoint(name)) {
			respond({ ok: false, kind: "blocked", status: 0, url: "" })
			return
		}

		void callApi(name, params as never).then(
			(result) => respond({ ok: true, result }),
			(err: unknown) => respond(failure(err)),
		)
	})
}
