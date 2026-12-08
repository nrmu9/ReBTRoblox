/** For files outside Roblox's api, such as CDN assets, feeds and page html. Skips the api client. */
export const fetchFile = (
	input: string | URL,
	init?: Omit<RequestInit, "method" | "body">,
): Promise<Response> => fetch(input, init)
